import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { Between, DataSource, IsNull, Repository } from 'typeorm';
import { toPage } from '../../common/dto/pagination.dto';
import { DataScope } from '../../common/enums';
import { monthRange, today } from '../../common/hr';
import { buildConveyanceBillPdf } from '../../common/pdf';
import { AuthUser, RequestMeta } from '../../common/types';
import { XLSX_TYPE, buildWorkbook } from '../../common/xlsx';
import { AuditService } from '../audit/audit.service';
import { EmployeeScopeService } from '../employees/employee-scope.service';
import { Employee } from '../employees/employee.entity';
import { Unit } from '../organisation/organisation.entity';
import {
  CreateMovementLogDto,
  ExportMovementBillDto,
  ExportMovementPayrollDto,
  ListMovementsDto,
  SaveTransportRuleDto,
  UpdateMovementLogDto,
  UpdateTransportRuleDto,
} from './movement.dto';
import { MovementEntry, MovementLog, TransportModeRule } from './movement.entity';
import {
  EXTRA_DEVIATION_MODES,
  computeMovementTotal,
  matchTransportRule,
  normalizeMovementEntry,
  round2,
} from './movement.util';

const ATTACH_FILE_RE = /^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function empName(e?: { firstName: string; lastName?: string | null } | null): string {
  return e ? `${e.firstName} ${e.lastName ?? ''}`.trim() : '—';
}

function detectFile(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length >= 4 && buf.slice(0, 4).toString('ascii') === '%PDF') return { ext: 'pdf', mime: 'application/pdf' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

@Injectable()
export class MovementsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(TransportModeRule) private readonly ruleRepo: Repository<TransportModeRule>,
    @InjectRepository(MovementLog) private readonly logRepo: Repository<MovementLog>,
    @InjectRepository(MovementEntry) private readonly entryRepo: Repository<MovementEntry>,
    @InjectRepository(Employee) private readonly empRepo: Repository<Employee>,
    @InjectRepository(Unit) private readonly unitRepo: Repository<Unit>,
    private readonly scope: EmployeeScopeService,
    private readonly audit: AuditService,
  ) {}

  private async getAttachDir(): Promise<string> {
    const base = resolve(process.env.UPLOAD_DIR ?? join(tmpdir(), 'hr-payroll-uploads'));
    const dir = join(base, 'movement-attachments');
    await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  private async loadScopedEmployee(employeeId: string, user: AuthUser): Promise<Employee> {
    const qb = this.empRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.department', 'dept')
      .leftJoinAndSelect('e.designation', 'desig')
      .leftJoinAndSelect('e.unit', 'unit')
      .leftJoinAndSelect('e.business', 'biz')
      .where('e.id = :id', { id: employeeId })
      .andWhere('e.deletedAt IS NULL');
    await this.scope.apply(qb, 'e', user);
    const emp = await qb.getOne();
    if (!emp) throw new NotFoundException('Employee not found or outside your access scope');
    return emp;
  }

  async uploadAttachment(file: { buffer: Buffer; originalname: string }, actor: AuthUser) {
    if (file.buffer.length > 5 * 1024 * 1024) {
      throw new BadRequestException('Supporting document must be 5 MB or smaller');
    }
    const detected = detectFile(file.buffer);
    if (!detected) {
      throw new BadRequestException('Upload a valid PDF, JPG, PNG, or WebP document (max 5 MB)');
    }
    const filename = `${randomUUID()}.${detected.ext}`;
    const dir = await this.getAttachDir();
    await fs.writeFile(join(dir, filename), file.buffer);
    return { attachmentUrl: `/api/movements/attachments/${filename}`, actorId: actor.id };
  }

  async readAttachment(file: string): Promise<{ buffer: Buffer; mime: string }> {
    if (!ATTACH_FILE_RE.test(file)) throw new NotFoundException('Document not found');
    const ext = file.split('.').pop() ?? '';
    const mime = MIME_BY_EXT[ext];
    if (!mime) throw new NotFoundException('Document not found');
    try {
      const dir = await this.getAttachDir();
      const buffer = await fs.readFile(join(dir, file));
      return { buffer, mime };
    } catch {
      throw new NotFoundException('Document not found');
    }
  }

  async getContext(user: AuthUser, targetEmployeeId?: string) {
    const empId = targetEmployeeId || user.employeeId;
    const [rules, units, deptRows, usedProjects] = await Promise.all([
      this.ruleRepo.find({ relations: { designation: true }, order: { priority: 'ASC', tierName: 'ASC' } }),
      this.unitRepo.find({ where: { isActive: true }, order: { name: 'ASC' } }),
      this.dataSource.query(`SELECT name FROM departments WHERE is_active = true ORDER BY name ASC`) as Promise<{ name: string }[]>,
      this.logRepo
        .createQueryBuilder('m')
        .select('DISTINCT m.projectName', 'projectName')
        .orderBy('m.projectName', 'ASC')
        .getRawMany<{ projectName: string }>(),
    ]);

    const projects = [
      ...new Set([
        ...deptRows.map((d) => d.name),
        ...units.map((u) => u.name),
        ...usedProjects.map((r) => r.projectName).filter(Boolean),
        'Head Office',
      ]),
    ];

    if (!empId) {
      return {
        employee: null,
        policy: { tierName: 'All Policies', allowedModes: [] as string[] },
        extraDeviationModes: EXTRA_DEVIATION_MODES,
        projects,
      };
    }

    const emp = await this.loadScopedEmployee(empId, user);
    const policy = matchTransportRule(emp.designationId, emp.designation?.name, rules);
    const defaultProject = emp.department?.name ?? emp.unit?.name ?? emp.workLocation ?? emp.business?.name ?? 'Head Office';

    return {
      employee: {
        id: emp.id,
        employeeNo: emp.employeeNo,
        name: empName(emp),
        designationId: emp.designationId,
        designation: emp.designation?.name ?? '—',
        departmentId: emp.departmentId,
        department: emp.department?.name ?? '—',
        projectName: defaultProject,
      },
      policy,
      extraDeviationModes: EXTRA_DEVIATION_MODES,
      projects: [...new Set([defaultProject, ...projects])],
    };
  }

  // ==================== Designation Transport Policy Rules ====================

  async listRules() {
    return this.ruleRepo.find({ relations: { designation: true }, order: { priority: 'ASC', createdAt: 'ASC' } });
  }

  async createRule(dto: SaveTransportRuleDto, actor: AuthUser, meta: RequestMeta) {
    if (actor.scope === DataScope.OWN) {
      throw new ForbiddenException('Only HR / Managers can manage transport policy rules');
    }
    const saved = await this.ruleRepo.save(
      this.ruleRepo.create({
        tierName: dto.tierName,
        designationKeywords: dto.designationKeywords.map((k) => k.trim()).filter(Boolean),
        designationId: dto.designationId ?? null,
        allowedModes: [...new Set(dto.allowedModes.map((m) => m.trim()).filter(Boolean))],
        priority: dto.priority ?? 100,
        isActive: dto.isActive ?? true,
      }),
    );
    await this.audit.log({ action: 'transport_rule.create', actor, entity: 'transport_mode_rule', entityId: saved.id, after: { ...saved }, meta });
    return this.ruleRepo.findOne({ where: { id: saved.id }, relations: { designation: true } });
  }

  async updateRule(id: string, dto: UpdateTransportRuleDto, actor: AuthUser, meta: RequestMeta) {
    if (actor.scope === DataScope.OWN) {
      throw new ForbiddenException('Only HR / Managers can manage transport policy rules');
    }
    const cur = await this.ruleRepo.findOne({ where: { id } });
    if (!cur) throw new NotFoundException('Transport mode rule not found');
    const before = { ...cur };
    if (dto.tierName !== undefined) cur.tierName = dto.tierName;
    if (dto.designationKeywords !== undefined) {
      cur.designationKeywords = dto.designationKeywords.map((k) => k.trim()).filter(Boolean);
    }
    if (dto.designationId !== undefined) cur.designationId = dto.designationId ?? null;
    if (dto.allowedModes !== undefined) {
      cur.allowedModes = [...new Set(dto.allowedModes.map((m) => m.trim()).filter(Boolean))];
    }
    if (dto.priority !== undefined) cur.priority = dto.priority;
    if (dto.isActive !== undefined) cur.isActive = dto.isActive;
    const saved = await this.ruleRepo.save(cur);
    await this.audit.log({ action: 'transport_rule.update', actor, entity: 'transport_mode_rule', entityId: id, before, after: { ...saved }, meta });
    return this.ruleRepo.findOne({ where: { id: saved.id }, relations: { designation: true } });
  }

  async deleteRule(id: string, actor: AuthUser, meta: RequestMeta) {
    if (actor.scope === DataScope.OWN) {
      throw new ForbiddenException('Only HR / Managers can manage transport policy rules');
    }
    const cur = await this.ruleRepo.findOne({ where: { id } });
    if (!cur) throw new NotFoundException('Transport mode rule not found');
    await this.ruleRepo.delete(id);
    await this.audit.log({ action: 'transport_rule.delete', actor, entity: 'transport_mode_rule', entityId: id, before: { ...cur }, meta });
  }

  // ==================== Movement Logs (Direct Submission) ====================

  private validateAndBuildEntries(
    entries: CreateMovementLogDto['entries'],
    allowedModes: string[],
  ) {
    const allowedSet = new Set(allowedModes.map((m) => m.toLowerCase()));
    return entries.map((raw, idx) => {
      const normalized = normalizeMovementEntry(raw);
      if (!normalized.officeVehicleUsed && normalized.transportModes.length === 0) {
        throw new BadRequestException(`Row ${idx + 1}: select at least one transport mode or enable Office Vehicle Used`);
      }
      if (!normalized.officeVehicleUsed && allowedSet.size > 0) {
        const hasDeviationMode = normalized.transportModes.some((m) => !allowedSet.has(m.toLowerCase()));
        // Deviation mode allowed cleanly; note is optional per policy ("optional Deviation / Emergency note")
        if (hasDeviationMode && raw.deviationNote) {
          // Recorded cleanly
        }
      }
      return {
        entryDate: raw.entryDate,
        fromLocation: raw.fromLocation,
        toLocation: raw.toLocation,
        purpose: raw.purpose,
        transportModes: normalized.transportModes,
        officeVehicleUsed: normalized.officeVehicleUsed,
        isFixedConveyance: normalized.isFixedConveyance,
        deviationNote: raw.deviationNote ?? null,
        amount: normalized.amount,
        attachmentUrl: raw.attachmentUrl ?? null,
        sortOrder: idx,
      };
    });
  }

  private decorateLog(log: MovementLog) {
    const entries = [...(log.entries ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
    return {
      id: log.id,
      employeeId: log.employeeId,
      employeeNo: log.employee?.employeeNo ?? '—',
      employeeName: empName(log.employee),
      designation: log.employee?.designation?.name ?? '—',
      department: log.employee?.department?.name ?? '—',
      logDate: log.logDate,
      projectName: log.projectName,
      totalAmount: round2(Number(log.totalAmount)),
      notes: log.notes,
      entries: entries.map((e) => ({
        id: e.id,
        entryDate: e.entryDate,
        fromLocation: e.fromLocation,
        toLocation: e.toLocation,
        purpose: e.purpose,
        transportModes: e.transportModes,
        officeVehicleUsed: e.officeVehicleUsed,
        isFixedConveyance: !!e.isFixedConveyance,
        deviationNote: e.deviationNote,
        amount: round2(Number(e.amount)),
        attachmentUrl: e.attachmentUrl,
        sortOrder: e.sortOrder,
      })),
      createdAt: log.createdAt,
      updatedAt: log.updatedAt,
    };
  }

  async createLog(actor: AuthUser, dto: CreateMovementLogDto, meta: RequestMeta) {
    const targetEmpId = dto.employeeId || actor.employeeId;
    if (!targetEmpId) throw new BadRequestException('Your user login is not linked to an employee profile');
    const emp = await this.loadScopedEmployee(targetEmpId, actor);
    const rules = await this.ruleRepo.find({ where: { isActive: true }, order: { priority: 'ASC' } });
    const policy = matchTransportRule(emp.designationId, emp.designation?.name, rules);

    const preparedEntries = this.validateAndBuildEntries(dto.entries, policy.allowedModes);
    const totalAmount = computeMovementTotal(preparedEntries);

    const createdId = await this.dataSource.transaction(async (m) => {
      const log = m.create(MovementLog, {
        employeeId: emp.id,
        logDate: dto.logDate,
        projectName: dto.projectName,
        totalAmount,
        notes: dto.notes ?? null,
        createdBy: actor.id,
      });
      const savedLog = await m.save(MovementLog, log);
      const entryRows = preparedEntries.map((item) => m.create(MovementEntry, { ...item, logId: savedLog.id }));
      await m.save(MovementEntry, entryRows);
      return savedLog.id;
    });

    await this.audit.log({
      action: 'movement.create',
      actor,
      entity: 'movement_log',
      entityId: createdId,
      after: { employeeId: emp.id, logDate: dto.logDate, projectName: dto.projectName, totalAmount, entryCount: preparedEntries.length },
      meta,
    });
    return this.getLog(createdId, actor);
  }

  async getLog(id: string, user: AuthUser) {
    const qb = this.logRepo
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.entries', 'ent')
      .innerJoinAndSelect('m.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'dept')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('m.id = :id', { id });
    await this.scope.apply(qb as never, 'e', user);
    const row = await qb.getOne();
    if (!row) throw new NotFoundException('Movement log not found');
    return this.decorateLog(row);
  }

  async updateLog(actor: AuthUser, id: string, dto: UpdateMovementLogDto, meta: RequestMeta) {
    const existing = await this.logRepo.findOne({ where: { id }, relations: { employee: { designation: true } } });
    if (!existing) throw new NotFoundException('Movement log not found');
    await this.loadScopedEmployee(existing.employeeId, actor);
    if (actor.scope === DataScope.OWN && existing.employeeId !== actor.employeeId) {
      throw new ForbiddenException('You can only edit your own movement logs');
    }

    const before = { logDate: existing.logDate, projectName: existing.projectName, totalAmount: existing.totalAmount };
    const rules = await this.ruleRepo.find({ where: { isActive: true }, order: { priority: 'ASC' } });
    const policy = matchTransportRule(existing.employee?.designationId, existing.employee?.designation?.name, rules);

    const nextDate = dto.logDate ?? existing.logDate;
    const nextProject = dto.projectName ?? existing.projectName;
    const nextNotes = dto.notes !== undefined ? (dto.notes ?? null) : existing.notes;
    let nextTotal = existing.totalAmount;

    await this.dataSource.transaction(async (m) => {
      if (dto.entries) {
        const prepared = this.validateAndBuildEntries(dto.entries, policy.allowedModes);
        nextTotal = computeMovementTotal(prepared);
        await m.delete(MovementEntry, { logId: id });
        await m.update(MovementLog, { id }, {
          logDate: nextDate,
          projectName: nextProject,
          notes: nextNotes,
          totalAmount: nextTotal,
        });
        await m.save(
          MovementEntry,
          prepared.map((item) => m.create(MovementEntry, { ...item, logId: id })),
        );
      } else {
        await m.update(MovementLog, { id }, {
          logDate: nextDate,
          projectName: nextProject,
          notes: nextNotes,
        });
      }
    });

    await this.audit.log({ action: 'movement.update', actor, entity: 'movement_log', entityId: id, before, after: { totalAmount: nextTotal }, meta });
    return this.getLog(id, actor);
  }

  async deleteLog(actor: AuthUser, id: string, meta: RequestMeta) {
    const existing = await this.logRepo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Movement log not found');
    const emp = await this.empRepo.findOne({ where: { id: existing.employeeId }, withDeleted: true });
    if (emp && !emp.deletedAt) {
      await this.loadScopedEmployee(existing.employeeId, actor);
      if (actor.scope === DataScope.OWN && existing.employeeId !== actor.employeeId) {
        throw new ForbiddenException('You can only delete your own movement logs');
      }
    } else if (actor.scope !== DataScope.ALL) {
      throw new ForbiddenException('Only administrators can delete logs for removed employees');
    }
    await this.logRepo.delete(id);
    await this.audit.log({ action: 'movement.delete', actor, entity: 'movement_log', entityId: id, before: { logDate: existing.logDate, totalAmount: existing.totalAmount }, meta });
  }

  private resolvePeriod(month?: string, year?: number): { from: string; to: string; label: string } {
    if (month) {
      const m = monthRange(month);
      return { from: m.from, to: m.to, label: m.month };
    }
    if (year) {
      return { from: `${year}-01-01`, to: `${year}-12-31`, label: String(year) };
    }
    const m = monthRange(today().slice(0, 7));
    return { from: m.from, to: m.to, label: m.month };
  }

  async listLogs(query: ListMovementsDto, user: AuthUser) {
    const { page = 1, limit = 20, month, year, employeeId, departmentId, projectName, search } = query;
    const period = month || year ? this.resolvePeriod(month, year) : null;

    const qb = this.logRepo
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.entries', 'ent')
      .innerJoinAndSelect('m.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'dept')
      .leftJoinAndSelect('e.designation', 'desig');

    await this.scope.apply(qb as never, 'e', user);
    if (period) qb.andWhere('m.logDate BETWEEN :from AND :to', { from: period.from, to: period.to });
    if (employeeId) qb.andWhere('m.employeeId = :eid', { eid: employeeId });
    if (departmentId) qb.andWhere('e.departmentId = :did', { did: departmentId });
    if (projectName) qb.andWhere('m.projectName ILIKE :proj', { proj: `%${projectName.replace(/[\\%_]/g, '\\$&')}%` });
    if (search) {
      const t = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere('(e.firstName ILIKE :t OR e.lastName ILIKE :t OR e.employeeNo ILIKE :t OR m.projectName ILIKE :t)', { t });
    }

    const [rows, total] = await qb
      .orderBy('m.logDate', 'DESC')
      .addOrderBy('m.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return toPage(rows.map((r) => this.decorateLog(r)), total, page, limit);
  }

  // ==================== Monthly Summary & Salary Processing ====================

  private async buildSummaryRows(
    filter: { month?: string; year?: number; employeeId?: string; departmentId?: string; projectName?: string },
    user: AuthUser,
  ) {
    const period = this.resolvePeriod(filter.month, filter.year);
    const qb = this.logRepo
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.entries', 'ent')
      .innerJoinAndSelect('m.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'dept')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('m.logDate BETWEEN :from AND :to', { from: period.from, to: period.to });

    await this.scope.apply(qb as never, 'e', user);
    if (filter.employeeId) qb.andWhere('m.employeeId = :eid', { eid: filter.employeeId });
    if (filter.departmentId) qb.andWhere('e.departmentId = :did', { did: filter.departmentId });
    if (filter.projectName) {
      qb.andWhere('m.projectName ILIKE :proj', { proj: `%${filter.projectName.replace(/[\\%_]/g, '\\$&')}%` });
    }

    const logs = await qb.orderBy('e.employeeNo', 'ASC').addOrderBy('m.logDate', 'ASC').getMany();

    const byEmp = new Map<
      string,
      {
        employeeId: string;
        employeeNo: string;
        employeeName: string;
        designation: string;
        department: string;
        projects: Set<string>;
        dates: Set<string>;
        tripCount: number;
        officeVehicleTrips: number;
        totalConveyanceAmount: number;
      }
    >();

    for (const log of logs) {
      const cur = byEmp.get(log.employeeId) ?? {
        employeeId: log.employeeId,
        employeeNo: log.employee?.employeeNo ?? '—',
        employeeName: empName(log.employee),
        designation: log.employee?.designation?.name ?? '—',
        department: log.employee?.department?.name ?? '—',
        projects: new Set<string>(),
        dates: new Set<string>(),
        tripCount: 0,
        officeVehicleTrips: 0,
        totalConveyanceAmount: 0,
      };
      cur.projects.add(log.projectName);
      for (const e of log.entries ?? []) {
        cur.dates.add(e.entryDate);
        cur.tripCount += 1;
        if (e.officeVehicleUsed) cur.officeVehicleTrips += 1;
        cur.totalConveyanceAmount = round2(cur.totalConveyanceAmount + Number(e.amount));
      }
      byEmp.set(log.employeeId, cur);
    }

    const rows = [...byEmp.values()].map((r) => ({
      employeeId: r.employeeId,
      employeeNo: r.employeeNo,
      employeeName: r.employeeName,
      designation: r.designation,
      department: r.department,
      projects: [...r.projects].join(', '),
      movementDays: r.dates.size,
      tripCount: r.tripCount,
      officeVehicleTrips: r.officeVehicleTrips,
      totalConveyanceAmount: round2(r.totalConveyanceAmount),
    }));

    return { period, rows, logs };
  }

  async getMonthlySummary(query: ListMovementsDto, user: AuthUser) {
    const { period, rows } = await this.buildSummaryRows(query, user);
    const grandTotal = round2(rows.reduce((s, r) => s + r.totalConveyanceAmount, 0));
    return { period: period.label, grandTotal, rows };
  }

  async exportPayrollSheet(query: ExportMovementPayrollDto, user: AuthUser, meta: RequestMeta) {
    const { period, rows } = await this.buildSummaryRows(query, user);
    const grandTotal = round2(rows.reduce((s, r) => s + r.totalConveyanceAmount, 0));
    const fmt = query.format ?? 'xlsx';
    await this.audit.log({ action: `movement.payroll.${fmt}`, actor: user, entity: 'movement_log', after: { period: period.label, count: rows.length, grandTotal }, meta });

    const headers = [
      'Employee ID',
      'Employee Name',
      'Designation',
      'Department',
      'Project(s)',
      'Movement Days',
      'Total Trips',
      'Office Vehicle Trips',
      'Total Conveyance Amount (BDT)',
    ];
    const dataRows: (string | number)[][] = rows.map((r) => [
      r.employeeNo,
      r.employeeName,
      r.designation,
      r.department,
      r.projects,
      r.movementDays,
      r.tripCount,
      r.officeVehicleTrips,
      r.totalConveyanceAmount,
    ]);
    dataRows.push(['', 'TOTAL', '', '', '', rows.reduce((s, r) => s + r.movementDays, 0), rows.reduce((s, r) => s + r.tripCount, 0), rows.reduce((s, r) => s + r.officeVehicleTrips, 0), grandTotal]);

    if (fmt === 'csv') {
      const esc = (v: string | number) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const csv = [headers.map(esc).join(','), ...dataRows.map((r) => r.map(esc).join(','))].join('\n');
      return {
        buf: Buffer.from(csv, 'utf8'),
        type: 'text/csv; charset=utf-8',
        filename: `conveyance-payroll-${period.label}.csv`,
      };
    }

    const buf = await buildWorkbook({
      sheetName: 'Conveyance Payroll',
      title: `Monthly Employee Conveyance Payroll Sheet (${period.label})`,
      headerRow: 4,
      headers,
      widths: [14, 24, 22, 18, 22, 14, 12, 18, 24],
      rows: dataRows,
    });
    return { buf, type: XLSX_TYPE, filename: `conveyance-payroll-${period.label}.xlsx` };
  }

  async exportBillPdf(query: ExportMovementBillDto, user: AuthUser, meta: RequestMeta) {
    let logs: MovementLog[] = [];
    let dateLabel = query.month || today();

    if (query.logId) {
      const qb = this.logRepo
        .createQueryBuilder('m')
        .leftJoinAndSelect('m.entries', 'ent')
        .innerJoinAndSelect('m.employee', 'e', 'e.deletedAt IS NULL')
        .leftJoinAndSelect('e.department', 'dept')
        .leftJoinAndSelect('e.designation', 'desig')
        .where('m.id = :id', { id: query.logId });
      await this.scope.apply(qb as never, 'e', user);
      const found = await qb.getOne();
      if (!found) throw new NotFoundException('Movement log not found');
      logs = [found];
      dateLabel = found.logDate;
    } else {
      const targetEmpId = user.scope === DataScope.OWN ? user.employeeId : query.employeeId || user.employeeId;
      if (!targetEmpId) throw new BadRequestException('Select an employee to export their official Conveyance Bill PDF');
      const res = await this.buildSummaryRows(
        { month: query.month, employeeId: targetEmpId, projectName: query.projectName },
        user,
      );
      logs = res.logs;
      dateLabel = res.period.label;
    }

    const empId = logs[0]?.employeeId ?? query.employeeId ?? user.employeeId;
    const emp = empId ? await this.loadScopedEmployee(empId, user) : null;
    const flatEntries = logs
      .flatMap((l) =>
        [...(l.entries ?? [])]
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((e) => ({
            date: e.entryDate,
            from: e.fromLocation,
            to: e.toLocation,
            purpose: e.purpose,
            transportMode: e.officeVehicleUsed ? 'Office Vehicle' : e.transportModes.join(' + '),
            note: e.officeVehicleUsed ? 'Office Vehicle (0)' : e.isFixedConveyance ? 'Fixed conveyance' : e.deviationNote,
            isFixedConveyance: !!e.isFixedConveyance,
            amount: Number(e.amount),
          })),
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    const totalAmount = round2(flatEntries.reduce((s, e) => s + e.amount, 0));
    const projectNames = [...new Set(logs.map((l) => l.projectName).filter(Boolean))];
    const defaultProj = emp?.department?.name ?? emp?.unit?.name ?? emp?.workLocation ?? emp?.business?.name ?? 'Head Office';

    const buf = buildConveyanceBillPdf({
      companyName: 'SMART PROPERTIES LIMITED',
      voucherTitle: 'EMPLOYEE MOVEMENT & CONVEYANCE BILL',
      date: dateLabel,
      employeeNo: emp?.employeeNo ?? logs[0]?.employee?.employeeNo ?? '—',
      employeeName: emp ? empName(emp) : empName(logs[0]?.employee),
      designation: emp?.designation?.name ?? logs[0]?.employee?.designation?.name ?? '—',
      department: emp?.department?.name ?? logs[0]?.employee?.department?.name ?? '—',
      projectName: projectNames.join(', ') || query.projectName || defaultProj,
      entries: flatEntries,
      totalAmount,
      preparedBy: emp ? empName(emp) : user.email,
    });

    await this.audit.log({ action: 'movement.bill.pdf', actor: user, entity: 'movement_log', after: { dateLabel, employeeId: empId, totalAmount }, meta });
    return {
      buf,
      type: 'application/pdf',
      filename: `conveyance-bill-${emp?.employeeNo ?? 'voucher'}-${dateLabel}.pdf`,
    };
  }
}
