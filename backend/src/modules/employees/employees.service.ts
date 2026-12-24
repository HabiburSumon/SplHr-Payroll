import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { randomUUID } from 'crypto';
import * as ExcelJS from 'exceljs';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { Readable } from 'stream';
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Page, toPage } from '../../common/dto/pagination.dto';
import { CryptoService } from '../../common/crypto/crypto.service';
import { EmployeeStatus, MaritalStatus, UserStatus } from '../../common/enums';
import { probationEnd } from '../../common/hr';
import { AuthUser, RequestMeta } from '../../common/types';
import { buildEmployeeCvPdf } from '../../export/letterhead/smartPropertiesPad';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RefreshToken } from '../auth/refresh-token.entity';
import { Department } from '../departments/department.entity';
import { Designation } from '../designations/designation.entity';
import { Grade } from '../designations/grade.entity';
import { BusinessConcern, Unit } from '../organisation/organisation.entity';
import { User } from '../users/user.entity';
import { IMPORT_COLUMNS, headerToColumn, mapRow, normalizeEnum, ImportRow } from './employee-import.util';
import {
  DocxParsedEmployeeRow,
  buildEmployeeListSampleDocx,
  parseEmployeeDocxBuffer,
} from './employee-docx-import.util';
import { EmployeeScopeService } from './employee-scope.service';
import { Employee, EmployeeChange, EmployeeEducation, EmployeeExperience } from './employee.entity';
import { CreateEmployeeDto, EducationDto, ExperienceDto, ListEmployeesDto, UpdateEmployeeDto } from './employees.dto';

const PLAIN_FIELDS = [
  'firstName', 'lastName', 'dateOfBirth', 'gender', 'bloodGroup', 'religion', 'maritalStatus', 'spouseName',
  'personalEmail', 'workEmail', 'phone', 'secondaryPhone',
  'emergencyContactName', 'emergencyContactPhone', 'emergencyContactRelation', 'presentAddress', 'permanentAddress',
  'tin', 'bankName', 'bankBranch', 'bankAccountName', 'routingBranchCode', 'pfEnabled', 'defaultSalary', 'defaultCashAmount', 'defaultIncomeTax', 'projectLocation', 'employmentType', 'status', 'joiningDate', 'probationEndDate',
  'confirmationDate', 'workLocation', 'businessId', 'unitId', 'departmentId', 'designationId', 'gradeId', 'managerId',
] as const;
type PlainField = (typeof PLAIN_FIELDS)[number];
const REQUIRED_ON_UPDATE: PlainField[] = ['firstName', 'employmentType', 'joiningDate', 'status'];
const REF_FIELDS: PlainField[] = ['businessId', 'unitId', 'departmentId', 'designationId', 'gradeId', 'managerId'];

export interface ImportReport {
  dryRun: boolean;
  total: number;
  valid: number;
  created: number;
  errors: { row: number; messages: string[] }[];
}

export interface DocxProjectMappingSuggestion {
  sourceName: string;
  suggestedText: string | null;
  rowCount: number;
  matchedDepartmentId: string | null;
  matchedDepartmentName: string | null;
}

export interface DocxPreviewRow extends DocxParsedEmployeeRow {
  action: 'new' | 'update' | 'warning';
  existingEmployeeId: string | null;
  existingEmployeeName: string | null;
}

export interface DocxPreviewReport {
  fileName: string;
  bannerLines: string[];
  headersDetected: string[];
  summary: {
    totalRows: number;
    employeesCount: number;
    newCount: number;
    updateCount: number;
    secondaryMergedCount: number;
    warningCount: number;
    invalidCount: number;
  };
  projects: DocxProjectMappingSuggestion[];
  rows: DocxPreviewRow[];
}

export type DocxUpsertPolicy = 'skip' | 'update' | 'create';

export interface DocxCommitOptions {
  upsertPolicy: DocxUpsertPolicy;
  projectMappings: Record<string, string>;
  applyTypoSuggestions?: boolean;
  defaultEmploymentType?: string;
  defaultJoiningDate?: string;
}

export interface DocxCommitReport {
  imported: number;
  updated: number;
  skipped: number;
  mergedContacts: number;
  createdDepartments: string[];
  errors: { row: number; employeeNo: string; message: string }[];
}

const PHOTO_FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const MIME_BY_EXT: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export function detectImageFormat(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

@Injectable()
export class EmployeesService {
  private readonly photosDir = resolve(process.env.UPLOAD_DIR || join(process.cwd(), 'uploads'), 'photos');
  private resolvedPhotosDir: string | null = null;
  constructor(
    @InjectRepository(Employee) private readonly repo: Repository<Employee>,
    @InjectRepository(EmployeeChange) private readonly changes: Repository<EmployeeChange>,
    @InjectRepository(EmployeeEducation) private readonly education: Repository<EmployeeEducation>,
    @InjectRepository(EmployeeExperience) private readonly experience: Repository<EmployeeExperience>,
    @InjectRepository(Department) private readonly departments: Repository<Department>,
    @InjectRepository(Designation) private readonly designations: Repository<Designation>,
    @InjectRepository(Grade) private readonly grades: Repository<Grade>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken) private readonly tokens: Repository<RefreshToken>,
    private readonly dataSource: DataSource,
    private readonly scope: EmployeeScopeService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ views
  private async view(e: Employee, user: AuthUser, withSecrets: boolean) {
    const { nidEncrypted, bankAccountNumberEncrypted, nidHash, ...rest } = e as Employee & {
      nidEncrypted?: string | null;
      bankAccountNumberEncrypted?: string | null;
      nidHash?: string | null;
    };
    void nidHash;
    const canSee = user.permissions.includes('employee:view-sensitive');
    let nid: string | null = null;
    let bankAccountNumber: string | null = null;
    if (withSecrets) {
      const n = this.crypto.decrypt(nidEncrypted);
      const b = this.crypto.decrypt(bankAccountNumberEncrypted);
      nid = canSee ? n : this.crypto.mask(n);
      bankAccountNumber = canSee ? b : this.crypto.mask(b);
      if (canSee && (n || b)) {
        await this.audit.log({ action: 'employee.sensitive.view', actor: user, entity: 'employee', entityId: e.id });
      }
    }
    return { ...rest, nid, bankAccountNumber, sensitiveVisible: canSee };
  }

  private baseQuery(user: AuthUser, opts: { secrets?: boolean } = {}) {
    const qb = this.repo.createQueryBuilder('e');
    if (opts.secrets) qb.addSelect(['e.nidEncrypted', 'e.bankAccountNumberEncrypted']);
    return { qb, user };
  }

  private async loadScoped(id: string, user: AuthUser, secrets = false) {
    const { qb } = this.baseQuery(user, { secrets });
    qb.leftJoinAndSelect('e.business', 'biz')
      .leftJoinAndSelect('e.unit', 'unit')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'g')
      .leftJoinAndSelect('e.grade', 'gr')
      .leftJoinAndSelect('e.manager', 'm')
      .leftJoinAndSelect('e.education', 'edu')
      .leftJoinAndSelect('e.experience', 'exp')
      .where('e.id = :id', { id });
    await this.scope.apply(qb, 'e', user);
    const e = await qb.getOne();
    if (!e) throw new NotFoundException('Employee not found');
    return e;
  }

  // ------------------------------------------------------------------- list
  async findAll(q: ListEmployeesDto, user: AuthUser): Promise<Page<unknown>> {
    const qb = this.listQuery(q);
    await this.scope.apply(qb, 'e', user);
    const sortMap: Record<string, string> = {
      employeeNo: 'e.employeeNo',
      name: 'e.firstName',
      joiningDate: 'e.joiningDate',
      department: 'd.name',
      status: 'e.status',
    };
    const col = sortMap[q.sortBy ?? 'employeeNo'];
    const dir = (q.sortDir ?? 'asc').toUpperCase() as 'ASC' | 'DESC';
    qb.orderBy(col, dir).addOrderBy('e.id', 'ASC');
    const [rows, total] = await qb.skip((q.page - 1) * q.limit).take(q.limit).getManyAndCount();
    return toPage(rows, total, q.page, q.limit);
  }

  private listQuery(q: Partial<ListEmployeesDto>) {
    const qb = this.repo
      .createQueryBuilder('e')
      .leftJoin('e.department', 'd')
      .leftJoin('e.designation', 'g')
      .leftJoin('e.manager', 'm')
      .leftJoin('e.business', 'b')
      .select([
        'e.id', 'e.employeeNo', 'e.firstName', 'e.lastName', 'e.workEmail', 'e.phone', 'e.status',
        'e.employmentType', 'e.joiningDate', 'e.departmentId', 'e.designationId', 'e.managerId', 'e.photoUrl',
        'e.businessId', 'b.id', 'b.code', 'd.id', 'd.name', 'd.code', 'g.id', 'g.name', 'm.id', 'm.firstName', 'm.lastName', 'm.employeeNo',
      ]);
    if (q.search) {
      q.search.split(/\s+/).filter(Boolean).slice(0, 5).forEach((term, i) => {
        const p = `s${i}`;
        qb.andWhere(
          `(e.firstName ILIKE :${p} OR e.lastName ILIKE :${p} OR e.employeeNo ILIKE :${p} OR e.workEmail ILIKE :${p} OR e.phone ILIKE :${p})`,
          { [p]: `%${term.replace(/[\\%_]/g, '\\$&')}%` },
        );
      });
    }
    if (q.businessId) qb.andWhere('e.businessId = :biz', { biz: q.businessId });
    if (q.departmentId) qb.andWhere('e.departmentId = :dep', { dep: q.departmentId });
    if (q.designationId) qb.andWhere('e.designationId = :des', { des: q.designationId });
    if (q.managerId) qb.andWhere('e.managerId = :mgr', { mgr: q.managerId });
    if (q.status) qb.andWhere('e.status = :st', { st: q.status });
    if (q.employmentType) qb.andWhere('e.employmentType = :et', { et: q.employmentType });
    return qb;
  }

  async findOne(id: string, user: AuthUser) {
    const e = await this.loadScoped(id, user, true);
    return this.view(e, user, true);
  }

  // ----------------------------------------------------------------- create
  /**
   * With a business concern the number is <CODE>-<running no>, e.g. SPL-001, counted per business.
   * Otherwise the group-wide EMP-000001 sequence is used. The counter row is locked by the upsert,
   * so concurrent creates in the same business never get the same number.
   */
  private async nextEmployeeNo(manager: EntityManager, businessId?: string | null): Promise<string> {
    if (businessId) {
      const biz = await manager.findOne(BusinessConcern, { where: { id: businessId } });
      if (!biz) throw new BadRequestException('Business not found');
      const [{ last_no }] = await manager.query(
        `INSERT INTO business_counters (business_id, last_no) VALUES ($1, 1)
         ON CONFLICT (business_id) DO UPDATE SET last_no = business_counters.last_no + 1
         RETURNING last_no`,
        [businessId],
      );
      return `${biz.code}-${String(last_no).padStart(3, '0')}`;
    }
    const [{ n }] = await manager.query("SELECT nextval('employee_no_seq') AS n");
    return `EMP-${String(n).padStart(6, '0')}`;
  }

  /** Validates every reference and business rule shared by create, update and import. */
  private async validateRefs(
    manager: EntityManager,
    next: Partial<Record<PlainField, unknown>>,
    selfId?: string,
  ): Promise<{ gradeFromDesignation?: string }> {
    const out: { gradeFromDesignation?: string } = {};
    const biz = next.businessId as string | null | undefined;
    const unit = next.unitId as string | null | undefined;
    const dep = next.departmentId as string | null | undefined;
    const des = next.designationId as string | null | undefined;
    const grade = next.gradeId as string | null | undefined;
    const mgr = next.managerId as string | null | undefined;

    if (biz && !(await manager.exists(BusinessConcern, { where: { id: biz, isActive: true } }))) {
      throw new BadRequestException('Business not found or inactive');
    }
    if (unit) {
      const u = await manager.findOne(Unit, { where: { id: unit, isActive: true } });
      if (!u) throw new BadRequestException('Unit not found or inactive');
      if (u.businessId !== biz) throw new BadRequestException('This unit belongs to a different business');
    }
    if (dep && !(await manager.exists(Department, { where: { id: dep, isActive: true } }))) {
      throw new BadRequestException('Department not found or inactive');
    }
    if (des) {
      const d = await manager.findOne(Designation, { where: { id: des, isActive: true } });
      if (!d) throw new BadRequestException('Designation not found or inactive');
      if (d.departmentId && dep && d.departmentId !== dep) {
        throw new BadRequestException('This designation belongs to a different department');
      }
      if (d.gradeId && !grade) out.gradeFromDesignation = d.gradeId;
    }
    if (grade && !(await manager.exists(Grade, { where: { id: grade, isActive: true } }))) {
      throw new BadRequestException('Grade not found or inactive');
    }
    if (mgr) {
      if (selfId && mgr === selfId) throw new BadRequestException('An employee cannot be their own manager');
      if (!(await manager.exists(Employee, { where: { id: mgr, deletedAt: IsNull() } }))) {
        throw new BadRequestException('Manager not found');
      }
      if (selfId) {
        // Walk up the management chain: it must never lead back to this employee.
        let cursor: string | null = mgr;
        for (let i = 0; i < 100 && cursor; i++) {
          if (cursor === selfId) throw new BadRequestException('This manager assignment would create a reporting loop');
          const row: { manager_id: string | null }[] = await manager.query('SELECT manager_id FROM employees WHERE id = $1', [cursor]);
          cursor = row[0]?.manager_id ?? null;
        }
      }
    }
    const join = next.joiningDate as string | undefined;
    for (const f of ['probationEndDate', 'confirmationDate'] as const) {
      const v = next[f] as string | undefined | null;
      if (v && join && v < join) throw new BadRequestException(`${f} cannot be before the joining date`);
    }
    return out;
  }

  private async assertUnique(manager: EntityManager, dto: { workEmail?: string | null; nid?: string | null }, selfId?: string) {
    if (dto.workEmail) {
      const qb = manager.createQueryBuilder(Employee, 'e').where('e.workEmail = :we', { we: dto.workEmail });
      if (selfId) qb.andWhere('e.id <> :id', { id: selfId });
      if (await qb.getExists()) throw new ConflictException('Another employee already uses this work email');
    }
    if (dto.nid) {
      const qb = manager.createQueryBuilder(Employee, 'e').withDeleted().where('e.nidHash = :h', { h: this.crypto.hash(dto.nid) });
      if (selfId) qb.andWhere('e.id <> :id', { id: selfId });
      if (await qb.getExists()) throw new ConflictException('An employee with this NID already exists');
    }
  }

  private async createWithManager(manager: EntityManager, dto: CreateEmployeeDto): Promise<Employee> {
    const { gradeFromDesignation } = await this.validateRefs(manager, dto as never);
    await this.assertUnique(manager, dto);
    const { nid, bankAccountNumber, ...rest } = dto;
    const autoProbationEnd =
      !dto.probationEndDate && dto.joiningDate ? probationEnd(dto.joiningDate, 6) : dto.probationEndDate;
    const emp = manager.create(Employee, {
      ...rest,
      spouseName: dto.maritalStatus === MaritalStatus.MARRIED ? (dto.spouseName ?? null) : null,
      probationEndDate: autoProbationEnd ?? null,
      lastName: dto.lastName ?? null,
      gradeId: dto.gradeId ?? gradeFromDesignation ?? null,
      status: dto.status ?? EmployeeStatus.ACTIVE,
      employeeNo: await this.nextEmployeeNo(manager, dto.businessId),
      nidEncrypted: this.crypto.encrypt(nid),
      nidHash: this.crypto.hash(nid),
      bankAccountNumberEncrypted: this.crypto.encrypt(bankAccountNumber),
    } as Partial<Employee>);
    return manager.save(emp);
  }

  async create(dto: CreateEmployeeDto, actor: AuthUser, meta: RequestMeta) {
    const saved = await this.dataSource.transaction((m) => this.createWithManager(m, dto));
    await this.audit.log({
      action: 'employee.create',
      actor,
      entity: 'employee',
      entityId: saved.id,
      after: { ...saved, nid: dto.nid ? 'set' : null, bankAccountNumber: dto.bankAccountNumber ? 'set' : null },
      meta,
    });
    await this.events.emitAsync('employee.created', { employeeId: saved.id });
    // The creator may not be allowed to see the new row under their data scope, so read it unscoped.
    const full = await this.repo.findOneOrFail({
      where: { id: saved.id },
      relations: { business: true, unit: true, department: true, designation: true, grade: true, manager: true, education: true, experience: true },
    });
    if (saved.managerId) {
      const empName = `${saved.firstName} ${saved.lastName ?? ''}`.trim();
      await this.notifications.notifyEmployees([saved.managerId], {
        category: 'employee',
        action: 'employee.create',
        title: 'New direct report',
        message: `${empName} (${saved.employeeNo}) was added to your team.`,
        link: `/employees/${saved.id}`,
        actor,
        entity: 'employee',
        entityId: saved.id,
      });
    }
    return this.view(full, actor, false);
  }

  // ----------------------------------------------------------------- update
  private async label(manager: EntityManager, field: PlainField, id: string | null): Promise<string | null> {
    if (!id) return null;
    if (field === 'businessId') {
      const b = await manager.findOne(BusinessConcern, { where: { id } });
      return b ? `${b.name} (${b.code})` : id;
    }
    if (field === 'unitId') return (await manager.findOne(Unit, { where: { id } }))?.name ?? id;
    if (field === 'departmentId') {
      const d = await manager.findOne(Department, { where: { id } });
      return d ? `${d.name} (${d.code})` : id;
    }
    if (field === 'designationId') return (await manager.findOne(Designation, { where: { id } }))?.name ?? id;
    if (field === 'gradeId') {
      const g = await manager.findOne(Grade, { where: { id } });
      return g ? `${g.name} (${g.code})` : id;
    }
    const m = await manager.findOne(Employee, { where: { id } });
    return m ? `${m.firstName} ${m.lastName ?? ''}`.trim() + ` (${m.employeeNo})` : id;
  }

  async update(id: string, dto: UpdateEmployeeDto, actor: AuthUser, meta: RequestMeta) {
    const current = await this.loadScoped(id, actor, true);
    const patch = dto as Record<string, unknown>;

    for (const f of REQUIRED_ON_UPDATE) {
      if (f in patch && (patch[f] === null || patch[f] === '')) throw new BadRequestException(`${f} cannot be empty`);
    }
    const next: Partial<Record<PlainField, unknown>> = {};
    for (const f of PLAIN_FIELDS) {
      if (f in patch) next[f] = patch[f] === '' ? null : patch[f];
    }
    // Auto-set probationEndDate to 6 months after joiningDate whenever joiningDate changes (unless explicitly set) or probationEndDate is cleared
    if (
      ('joiningDate' in next && typeof next.joiningDate === 'string' && !('probationEndDate' in next)) ||
      ('probationEndDate' in next && next.probationEndDate === null)
    ) {
      const jd = (next.joiningDate ?? current.joiningDate) as string | undefined;
      if (jd) next.probationEndDate = probationEnd(jd, 6);
    }
    // Validate against the merged result, not just the delta.
    const merged = { ...Object.fromEntries(PLAIN_FIELDS.map((f) => [f, (current as never)[f]])), ...next };
    // Clear spouse name if employee is not married
    if (merged.maritalStatus !== MaritalStatus.MARRIED && ('maritalStatus' in next || 'spouseName' in next)) {
      next.spouseName = null;
      merged.spouseName = null;
    }
    const before = { ...current };

    const diffs = await this.dataSource.transaction(async (m) => {
      await this.validateRefs(m, merged, id);
      await this.assertUnique(m, { workEmail: next.workEmail as string | null, nid: patch.nid as string | undefined }, id);

      const rows: Partial<EmployeeChange>[] = [];
      const changed: Partial<Employee> = {};
      for (const f of PLAIN_FIELDS) {
        if (!(f in next)) continue;
        const oldV = (current as never)[f] ?? null;
        const newV = next[f] ?? null;
        if (String(oldV ?? '') === String(newV ?? '')) continue;
        (changed as Record<string, unknown>)[f] = newV;
        const isRef = REF_FIELDS.includes(f);
        rows.push({
          employeeId: id,
          field: f,
          oldValue: isRef ? await this.label(m, f, oldV as string | null) : oldV === null ? null : String(oldV),
          newValue: isRef ? await this.label(m, f, newV as string | null) : newV === null ? null : String(newV),
          changedBy: actor.id,
          changedByEmail: actor.email,
        });
      }
      if ('nid' in patch) {
        const v = (patch.nid as string | null) || null;
        changed.nidEncrypted = this.crypto.encrypt(v);
        changed.nidHash = this.crypto.hash(v);
        rows.push({ employeeId: id, field: 'nid', oldValue: '[hidden]', newValue: v ? '[changed]' : null, changedBy: actor.id, changedByEmail: actor.email });
      }
      if ('bankAccountNumber' in patch) {
        const v = (patch.bankAccountNumber as string | null) || null;
        changed.bankAccountNumberEncrypted = this.crypto.encrypt(v);
        rows.push({ employeeId: id, field: 'bankAccountNumber', oldValue: '[hidden]', newValue: v ? '[changed]' : null, changedBy: actor.id, changedByEmail: actor.email });
      }
      if (Object.keys(changed).length) await m.update(Employee, id, changed);
      if (rows.length) await m.insert(EmployeeChange, rows);
      return rows;
    });

    if (diffs.length) {
      await this.audit.log({
        action: 'employee.update',
        actor,
        entity: 'employee',
        entityId: id,
        before: Object.fromEntries(diffs.map((d) => [d.field!, d.oldValue])),
        after: Object.fromEntries(diffs.map((d) => [d.field!, d.newValue])),
        meta,
      });
      const fieldSummary = diffs.map((d) => d.field).slice(0, 4).join(', ') + (diffs.length > 4 ? ` (+${diffs.length - 4} more)` : '');
      await this.notifications.notifyEmployees([id], {
        category: 'employee',
        action: 'employee.update',
        title: 'Profile updated',
        message: `Your employee profile was updated by ${actor.email} (${fieldSummary}).`,
        link: `/employees/${id}`,
        actor,
        entity: 'employee',
        entityId: id,
      });
      const mgrDiff = diffs.find((d) => d.field === 'managerId');
      if (mgrDiff && merged.managerId) {
        const empName = `${merged.firstName} ${merged.lastName ?? ''}`.trim();
        await this.notifications.notifyEmployees([merged.managerId as string], {
          category: 'employee',
          action: 'employee.manager.assigned',
          title: 'New direct report',
          message: `${empName} (${current.employeeNo}) now reports to you.`,
          link: `/employees/${id}`,
          actor,
          entity: 'employee',
          entityId: id,
        });
      }
    }
    void before;
    if (diffs.some((d) => d.field === 'employmentType' || d.field === 'joiningDate')) {
      await this.events.emitAsync('employee.updated', { employeeId: id });
    }
    const fresh = await this.loadScoped(id, actor, true);
    return this.view(fresh, actor, true);
  }

  // ----------------------------------------------------------------- delete
  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const emp = await this.loadScoped(id, actor);
    const [heads, reports] = await Promise.all([
      this.departments.count({ where: { headEmployeeId: id, isActive: true } }),
      this.repo.count({ where: { managerId: id, deletedAt: IsNull() } }),
    ]);
    if (heads) throw new ConflictException('This employee heads a department. Assign another head first.');
    if (reports) throw new ConflictException(`${reports} employee(s) report to this person. Reassign them first.`);

    await this.dataSource.transaction(async (m) => {
      await m.softDelete(Employee, id);
      const user = await m.findOne(User, { where: { employeeId: id } });
      if (user) {
        await m.update(User, user.id, { status: UserStatus.INACTIVE });
        await m.update(RefreshToken, { userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() });
      }
      // Clean up open/pending leave & active payroll artifacts for the deleted employee
      await m.query(
        `UPDATE leave_requests SET status = 'cancelled', rejection_reason = COALESCE(rejection_reason, 'Employee deleted')
         WHERE employee_id = $1 AND status = 'pending'`,
        [id],
      );
      await m.query(
        `UPDATE salary_structures SET is_active = false, effective_to = CURRENT_DATE
         WHERE employee_id = $1 AND is_active = true`,
        [id],
      );
      const draftRuns: { pay_run_id: string }[] = await m.query(
        `DELETE FROM payslips WHERE employee_id = $1 AND pay_status = 'draft' RETURNING pay_run_id`,
        [id],
      );
      const runIds = [...new Set(draftRuns.map((r) => r.pay_run_id))];
      for (const rid of runIds) {
        await m.query(
          `UPDATE pay_runs pr SET
             employee_count = sub.cnt,
             total_gross = sub.gross,
             total_deductions = sub.ded,
             total_net = sub.net,
             total_cash = sub.cash,
             total_bank = sub.bank,
             total_pf_contribution = sub.pf
           FROM (
             SELECT COUNT(*)::int AS cnt,
                    COALESCE(SUM(gross_earnings), 0) AS gross,
                    COALESCE(SUM(total_deductions), 0) AS ded,
                    COALESCE(SUM(net_pay), 0) AS net,
                    COALESCE(SUM(cash_amount), 0) AS cash,
                    COALESCE(SUM(bank_amount), 0) AS bank,
                    COALESCE(SUM(pf_employer_contribution), 0) AS pf
             FROM payslips WHERE pay_run_id = $1
           ) sub
           WHERE pr.id = $1`,
          [rid],
        );
      }
    });
    await this.audit.log({
      action: 'employee.delete',
      actor,
      entity: 'employee',
      entityId: id,
      before: { employeeNo: emp.employeeNo, name: `${emp.firstName} ${emp.lastName ?? ''}`.trim() },
      meta,
    });
  }

  async exportCvPdf(id: string, actor: AuthUser, meta: RequestMeta): Promise<{ buffer: Buffer; filename: string }> {
    const e = await this.loadScoped(id, actor, true);
    const canSee = actor.permissions.includes('employee:view-sensitive');
    const rawNid = this.crypto.decrypt(e.nidEncrypted);
    const rawBank = this.crypto.decrypt(e.bankAccountNumberEncrypted);
    const nid = canSee ? rawNid : this.crypto.mask(rawNid);
    const bankAccountNumber = canSee ? rawBank : this.crypto.mask(rawBank);

    const fmtLabel = (v: string | null | undefined) =>
      v ? v.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()) : null;

    let photoJpeg: Buffer | null = null;
    const prefix = `/api/employees/${e.id}/photo/`;
    if (e.photoUrl && e.photoUrl.startsWith(prefix)) {
      const file = e.photoUrl.slice(prefix.length);
      if (PHOTO_FILE_RE.test(file) && file.toLowerCase().endsWith('.jpg')) {
        const dir = await this.getPhotosDir().catch(() => this.photosDir);
        photoJpeg = await fs.readFile(join(dir, file)).catch(() => null);
      }
    }

    const name = `${e.firstName} ${e.lastName ?? ''}`.trim();
    const initialsStr = `${e.firstName?.[0] ?? ''}${e.lastName?.[0] ?? e.firstName?.[1] ?? ''}`.toUpperCase();
    const emergency = [
      e.emergencyContactName,
      e.emergencyContactRelation ? `(${e.emergencyContactRelation})` : null,
      e.emergencyContactPhone,
    ]
      .filter(Boolean)
      .join(' ');

    const education = [...(e.education ?? [])].sort((a, b) => (b.passingYear ?? 0) - (a.passingYear ?? 0));
    const experience = [...(e.experience ?? [])].sort((a, b) => (b.fromDate ?? '').localeCompare(a.fromDate ?? ''));

    const buffer = buildEmployeeCvPdf({
      employeeNo: e.employeeNo,
      fullName: name,
      initials: initialsStr,
      status: fmtLabel(e.status) ?? e.status,
      employmentType: fmtLabel(e.employmentType) ?? e.employmentType,
      designation: e.designation?.name ?? null,
      department: e.department?.name ?? null,
      business: e.business ? `${e.business.name} (${e.business.code})` : null,
      workEmail: e.workEmail,
      personalEmail: e.personalEmail,
      phone: e.phone,
      secondaryPhone: e.secondaryPhone,
      workLocation: e.workLocation,
      projectLocation: e.projectLocation,
      managerName: e.manager ? `${e.manager.firstName} ${e.manager.lastName ?? ''}`.trim() : null,
      joiningDate: e.joiningDate,
      probationEndDate: e.probationEndDate,
      confirmationDate: e.confirmationDate,
      dateOfBirth: e.dateOfBirth,
      gender: fmtLabel(e.gender),
      bloodGroup: e.bloodGroup,
      religion: e.religion,
      maritalStatus: fmtLabel(e.maritalStatus),
      spouseName: e.maritalStatus === MaritalStatus.MARRIED ? e.spouseName : null,
      presentAddress: e.presentAddress,
      permanentAddress: e.permanentAddress,
      emergencyContact: emergency || null,
      nid,
      tin: e.tin,
      bankName: e.bankName,
      bankBranch: e.bankBranch,
      bankAccountName: e.bankAccountName,
      bankAccountNumber,
      pfEnabled: !!e.pfEnabled,
      photoJpeg,
      education,
      experience,
      letterhead: true,
    });

    await this.audit.log({
      action: 'employee.cv.export',
      actor,
      entity: 'employee',
      entityId: e.id,
      meta,
    });

    const safeName = name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Employee';
    return { buffer, filename: `CV-${e.employeeNo}-${safeName}.pdf` };
  }

  // ----------------------------------------------------------- profile photo
  private async loadPhotoEditorTarget(id: string, actor: AuthUser): Promise<Employee> {
    const isSelf = !!actor.employeeId && actor.employeeId === id;
    const canAdmin = actor.permissions.includes('employee:update');
    if (!isSelf && !canAdmin) {
      throw new ForbiddenException({ message: 'You do not have permission to update this profile photo', code: 'FORBIDDEN' });
    }
    if (canAdmin) return this.loadScoped(id, actor);
    const emp = await this.repo.findOne({ where: { id } });
    if (!emp) throw new NotFoundException('Employee not found');
    return emp;
  }

  private async getPhotosDir(): Promise<string> {
    if (this.resolvedPhotosDir) return this.resolvedPhotosDir;
    try {
      await fs.mkdir(this.photosDir, { recursive: true });
      this.resolvedPhotosDir = this.photosDir;
      return this.photosDir;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
        const fallback = join(tmpdir(), 'hr-payroll-uploads', 'photos');
        await fs.mkdir(fallback, { recursive: true });
        this.resolvedPhotosDir = fallback;
        return fallback;
      }
      throw err;
    }
  }

  private async deleteStoredPhoto(id: string, photoUrl: string | null | undefined) {
    const prefix = `/api/employees/${id}/photo/`;
    if (!photoUrl || !photoUrl.startsWith(prefix)) return;
    const file = photoUrl.slice(prefix.length);
    if (!PHOTO_FILE_RE.test(file)) return;
    const dir = await this.getPhotosDir().catch(() => this.photosDir);
    await fs.unlink(join(dir, file)).catch(() => undefined);
  }

  async uploadPhoto(id: string, file: { buffer: Buffer; originalname: string }, actor: AuthUser, meta: RequestMeta) {
    const emp = await this.loadPhotoEditorTarget(id, actor);
    if (file.buffer.length > 2 * 1024 * 1024) {
      throw new BadRequestException('Image must be 2 MB or smaller');
    }
    const detected = detectImageFormat(file.buffer);
    if (!detected) {
      throw new BadRequestException('Upload a valid JPG, PNG, or WebP image (max 2 MB)');
    }
    const filename = `${randomUUID()}.${detected.ext}`;
    const dir = await this.getPhotosDir();
    await fs.writeFile(join(dir, filename), file.buffer);

    const nextUrl = `/api/employees/${id}/photo/${filename}`;
    const prevUrl = emp.photoUrl;
    await this.repo.update(id, { photoUrl: nextUrl });
    await this.deleteStoredPhoto(id, prevUrl);

    await this.changes.insert({
      employeeId: id,
      field: 'photoUrl',
      oldValue: prevUrl ? '[photo]' : null,
      newValue: '[photo]',
      changedBy: actor.id,
      changedByEmail: actor.email,
    });
    await this.audit.log({
      action: 'employee.photo.update',
      actor,
      entity: 'employee',
      entityId: id,
      before: { photoUrl: prevUrl },
      after: { photoUrl: nextUrl },
      meta,
    });
    await this.notifications.notifyEmployees([id], {
      category: 'employee',
      action: 'employee.photo.update',
      title: 'Profile photo updated',
      message: `Your profile photo was updated by ${actor.email}.`,
      link: `/employees/${id}`,
      actor,
      entity: 'employee',
      entityId: id,
    });
    return { photoUrl: nextUrl };
  }

  async removePhoto(id: string, actor: AuthUser, meta: RequestMeta) {
    const emp = await this.loadPhotoEditorTarget(id, actor);
    if (!emp.photoUrl) return;
    const prevUrl = emp.photoUrl;
    await this.repo.update(id, { photoUrl: null });
    await this.deleteStoredPhoto(id, prevUrl);

    await this.changes.insert({
      employeeId: id,
      field: 'photoUrl',
      oldValue: '[photo]',
      newValue: null,
      changedBy: actor.id,
      changedByEmail: actor.email,
    });
    await this.audit.log({
      action: 'employee.photo.remove',
      actor,
      entity: 'employee',
      entityId: id,
      before: { photoUrl: prevUrl },
      meta,
    });
    await this.notifications.notifyEmployees([id], {
      category: 'employee',
      action: 'employee.photo.remove',
      title: 'Profile photo removed',
      message: `Your profile photo was removed by ${actor.email}.`,
      link: `/employees/${id}`,
      actor,
      entity: 'employee',
      entityId: id,
    });
  }

  async readPhoto(id: string, file: string): Promise<{ buffer: Buffer; mime: string }> {
    if (!PHOTO_FILE_RE.test(file)) throw new NotFoundException('Photo not found');
    const emp = await this.repo.findOne({ where: { id }, select: { id: true, photoUrl: true } });
    const expected = `/api/employees/${id}/photo/${file}`;
    if (!emp || emp.photoUrl !== expected) throw new NotFoundException('Photo not found');
    const ext = file.split('.').pop() ?? '';
    const mime = MIME_BY_EXT[ext];
    if (!mime) throw new NotFoundException('Photo not found');
    try {
      const dir = await this.getPhotosDir();
      const buffer = await fs.readFile(join(dir, file));
      return { buffer, mime };
    } catch {
      throw new NotFoundException('Photo not found');
    }
  }

  // ---------------------------------------------------------------- history
  async history(id: string, user: AuthUser) {
    await this.loadScoped(id, user);
    return this.changes.find({ where: { employeeId: id }, order: { changedAt: 'DESC' }, take: 500 });
  }

  // ------------------------------------------------- education / experience
  async addEducation(id: string, dto: EducationDto, actor: AuthUser, meta: RequestMeta) {
    await this.loadScoped(id, actor);
    const row = await this.education.save(this.education.create({ ...dto, employeeId: id }));
    await this.audit.log({ action: 'employee.education.add', actor, entity: 'employee', entityId: id, after: { ...dto }, meta });
    await this.notifications.notifyEmployees([id], {
      category: 'employee',
      action: 'employee.education.add',
      title: 'Education record added',
      message: `${dto.degree} (${dto.institution}) was added to your profile.`,
      link: `/employees/${id}`,
      actor,
      entity: 'employee',
      entityId: id,
    });
    return row;
  }

  async removeEducation(id: string, rowId: string, actor: AuthUser, meta: RequestMeta) {
    await this.loadScoped(id, actor);
    const res = await this.education.delete({ id: rowId, employeeId: id });
    if (!res.affected) throw new NotFoundException('Education record not found');
    await this.audit.log({ action: 'employee.education.remove', actor, entity: 'employee', entityId: id, before: { rowId }, meta });
    await this.notifications.notifyEmployees([id], {
      category: 'employee',
      action: 'employee.education.remove',
      title: 'Education record removed',
      message: `An education entry on your profile was removed by ${actor.email}.`,
      link: `/employees/${id}`,
      actor,
      entity: 'employee',
      entityId: id,
    });
  }

  async addExperience(id: string, dto: ExperienceDto, actor: AuthUser, meta: RequestMeta) {
    await this.loadScoped(id, actor);
    if (dto.fromDate && dto.toDate && dto.toDate < dto.fromDate) throw new BadRequestException('toDate cannot be before fromDate');
    const row = await this.experience.save(this.experience.create({ ...dto, employeeId: id }));
    await this.audit.log({ action: 'employee.experience.add', actor, entity: 'employee', entityId: id, after: { ...dto }, meta });
    await this.notifications.notifyEmployees([id], {
      category: 'employee',
      action: 'employee.experience.add',
      title: 'Work experience added',
      message: `${dto.title} at ${dto.company} was added to your profile.`,
      link: `/employees/${id}`,
      actor,
      entity: 'employee',
      entityId: id,
    });
    return row;
  }

  async removeExperience(id: string, rowId: string, actor: AuthUser, meta: RequestMeta) {
    await this.loadScoped(id, actor);
    const res = await this.experience.delete({ id: rowId, employeeId: id });
    if (!res.affected) throw new NotFoundException('Experience record not found');
    await this.audit.log({ action: 'employee.experience.remove', actor, entity: 'employee', entityId: id, before: { rowId }, meta });
    await this.notifications.notifyEmployees([id], {
      category: 'employee',
      action: 'employee.experience.remove',
      title: 'Work experience removed',
      message: `A work experience entry on your profile was removed by ${actor.email}.`,
      link: `/employees/${id}`,
      actor,
      entity: 'employee',
      entityId: id,
    });
  }

  // ----------------------------------------------------------------- export
  async exportXlsx(q: ListEmployeesDto, actor: AuthUser, meta: RequestMeta): Promise<Buffer> {
    const qb = this.listQuery(q);
    await this.scope.apply(qb, 'e', actor);
    const rows = await qb.orderBy('e.employeeNo', 'ASC').take(50_000).getMany();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'HR & Payroll';
    const ws = wb.addWorksheet('Employees');
    ws.columns = [
      { header: 'Employee No', key: 'no', width: 14 },
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Work email', key: 'email', width: 30 },
      { header: 'Phone', key: 'phone', width: 18 },
      { header: 'Department', key: 'dept', width: 24 },
      { header: 'Designation', key: 'des', width: 24 },
      { header: 'Manager', key: 'mgr', width: 26 },
      { header: 'Employment type', key: 'type', width: 16 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Joining date', key: 'join', width: 14 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    for (const e of rows) {
      ws.addRow({
        no: e.employeeNo,
        name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
        email: e.workEmail ?? '',
        phone: e.phone ?? '',
        dept: e.department?.name ?? '',
        des: e.designation?.name ?? '',
        mgr: e.manager ? `${e.manager.firstName} ${e.manager.lastName ?? ''}`.trim() : '',
        type: e.employmentType,
        status: e.status,
        join: e.joiningDate,
      });
    }
    await this.audit.log({ action: 'employee.export', actor, entity: 'employee', after: { rows: rows.length }, meta });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  async importTemplate(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Employees');
    ws.addRow([...IMPORT_COLUMNS]);
    ws.addRow([
      'Rahim', 'Uddin', 'rahim.uddin@example.com', '', '+8801712345678', 'male', '1994-03-12', '', '',
      'permanent', '2026-01-15', 'FIN', 'Accountant', 'G5', 'Dhaka HQ', '',
    ]);
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 20));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  // ----------------------------------------------------------------- import
  async importFile(file: { buffer: Buffer; originalname: string }, dryRun: boolean, actor: AuthUser, meta: RequestMeta): Promise<ImportReport> {
    const wb = new ExcelJS.Workbook();
    try {
      if (/\.csv$/i.test(file.originalname)) await wb.csv.read(Readable.from(file.buffer));
      else await wb.xlsx.load(file.buffer as never);
    } catch {
      throw new BadRequestException('The file could not be read. Upload an .xlsx or .csv file.');
    }
    const ws = wb.worksheets[0];
    if (!ws || ws.rowCount < 2) throw new BadRequestException('The file has no data rows');
    if (ws.rowCount > 2001) throw new BadRequestException('Import is limited to 2000 rows per file');

    const headers = (ws.getRow(1).values as unknown[]).slice(1).map(headerToColumn);
    for (const required of ['firstName', 'employmentType', 'joiningDate'] as const) {
      if (!headers.includes(required)) throw new BadRequestException(`Missing required column: ${required}`);
    }

    const rows: { n: number; data: ImportRow }[] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n === 1) return;
      const data = mapRow(headers, (row.values as unknown[]).slice(1));
      if (Object.keys(data).length) rows.push({ n, data });
    });

    const [depts, desigs, grades] = await Promise.all([
      this.departments.find({ where: { isActive: true } }),
      this.designations.find({ where: { isActive: true } }),
      this.grades.find({ where: { isActive: true } }),
    ]);
    const [bizs, unitRows] = await Promise.all([this.dataSource.getRepository(BusinessConcern).find({ where: { isActive: true } }), this.dataSource.getRepository(Unit).find({ where: { isActive: true } })]);
    const bizByCode = new Map(bizs.map((b) => [b.code.toLowerCase(), b]));
    const deptByCode = new Map(depts.map((d) => [d.code.toLowerCase(), d]));
    const gradeByCode = new Map(grades.map((g) => [g.code.toLowerCase(), g]));
    const emails = rows.map((r) => r.data.workEmail?.toLowerCase()).filter(Boolean) as string[];
    const existingEmails = new Set(
      emails.length ? (await this.repo.find({ where: { workEmail: In(emails) }, select: { workEmail: true } })).map((e) => e.workEmail!.toLowerCase()) : [],
    );
    const mgrNos = [...new Set(rows.map((r) => r.data.managerEmployeeNo).filter(Boolean))] as string[];
    const mgrByNo = new Map(
      (mgrNos.length ? await this.repo.find({ where: { employeeNo: In(mgrNos) }, select: { id: true, employeeNo: true } }) : []).map((m) => [m.employeeNo, m.id]),
    );

    const errors: ImportReport['errors'] = [];
    const dtos: { n: number; dto: CreateEmployeeDto }[] = [];
    const seenEmail = new Set<string>();
    const seenNid = new Set<string>();

    for (const { n, data } of rows) {
      const messages: string[] = [];
      const biz = data.businessCode ? bizByCode.get(data.businessCode.toLowerCase()) : undefined;
      if (data.businessCode && !biz) messages.push(`unknown businessCode "${data.businessCode}"`);
      const unit = data.unitName && biz ? unitRows.find((u) => u.businessId === biz.id && u.name.toLowerCase() === data.unitName!.toLowerCase()) : undefined;
      if (data.unitName && !unit) messages.push(`unknown unitName "${data.unitName}" for this business`);
      const dept = data.departmentCode ? deptByCode.get(data.departmentCode.toLowerCase()) : undefined;
      if (data.departmentCode && !dept) messages.push(`unknown departmentCode "${data.departmentCode}"`);
      const grade = data.gradeCode ? gradeByCode.get(data.gradeCode.toLowerCase()) : undefined;
      if (data.gradeCode && !grade) messages.push(`unknown gradeCode "${data.gradeCode}"`);
      let designationId: string | undefined;
      if (data.designationName) {
        const matches = desigs.filter(
          (d) => d.name.toLowerCase() === data.designationName!.toLowerCase() && (!d.departmentId || !dept || d.departmentId === dept.id),
        );
        if (matches.length === 0) messages.push(`unknown designationName "${data.designationName}"`);
        else {
          designationId = (matches.find((d) => d.departmentId === dept?.id) ?? matches[0]).id;
        }
      }
      const managerId = data.managerEmployeeNo ? mgrByNo.get(data.managerEmployeeNo) : undefined;
      if (data.managerEmployeeNo && !managerId) messages.push(`unknown managerEmployeeNo "${data.managerEmployeeNo}"`);

      const dto = plainToInstance(CreateEmployeeDto, {
        firstName: data.firstName,
        lastName: data.lastName,
        workEmail: data.workEmail,
        personalEmail: data.personalEmail,
        phone: data.phone,
        gender: normalizeEnum(data.gender),
        dateOfBirth: data.dateOfBirth,
        nid: data.nid,
        tin: data.tin,
        employmentType: normalizeEnum(data.employmentType),
        joiningDate: data.joiningDate,
        workLocation: data.workLocation,
        businessId: biz?.id,
        unitId: unit?.id,
        departmentId: dept?.id,
        designationId,
        gradeId: grade?.id,
        managerId,
      });
      for (const e of validateSync(dto, { whitelist: true })) messages.push(...Object.values(e.constraints ?? {}));

      const em = dto.workEmail?.toLowerCase();
      if (em) {
        if (existingEmails.has(em)) messages.push(`workEmail ${em} is already in use`);
        if (seenEmail.has(em)) messages.push(`workEmail ${em} appears more than once in the file`);
        seenEmail.add(em);
      }
      if (dto.nid) {
        if (seenNid.has(dto.nid)) messages.push('nid appears more than once in the file');
        seenNid.add(dto.nid);
      }
      if (messages.length) errors.push({ row: n, messages });
      else dtos.push({ n, dto });
    }

    const report: ImportReport = { dryRun, total: rows.length, valid: dtos.length, created: 0, errors };
    if (dryRun || errors.length) return report;

    // All-or-nothing: either every row is created or none is.
    try {
      await this.dataSource.transaction(async (m) => {
        for (const { dto } of dtos) {
          await this.createWithManager(m, dto);
          report.created++;
        }
      });
    } catch (err) {
      report.created = 0;
      if (err instanceof ConflictException || err instanceof BadRequestException) {
        report.errors.push({ row: 0, messages: [(err as Error).message] });
        return report;
      }
      throw err;
    }
    await this.audit.log({ action: 'employee.import', actor, entity: 'employee', after: { created: report.created, file: file.originalname }, meta });
    return report;
  }

  // ------------------------------------------------------- Smart Properties .docx Import

  docxImportTemplate(): Buffer {
    return buildEmployeeListSampleDocx();
  }

  private matchDepartmentForProject(projectName: string, depts: Department[]): Department | null {
    const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const target = clean(projectName);
    if (!target) return null;
    const exact = depts.find((d) => clean(d.name) === target || clean(d.code) === target);
    if (exact) return exact;
    const partial = depts.find(
      (d) => clean(d.name).includes(target) || (target.length >= 4 && target.includes(clean(d.name))),
    );
    return partial ?? null;
  }

  async previewDocxImport(file: { buffer: Buffer; originalname: string }): Promise<DocxPreviewReport> {
    if (!/\.docx$/i.test(file.originalname)) {
      throw new BadRequestException('Please upload a Word (.docx) file');
    }
    let parsed;
    try {
      parsed = parseEmployeeDocxBuffer(file.buffer);
    } catch (err) {
      throw new BadRequestException((err as Error).message || 'Failed to parse .docx document');
    }

    const depts = await this.departments.find({ where: { isActive: true }, order: { name: 'ASC' } });
    const empNos = [...new Set(parsed.rows.map((r) => r.employeeNo).filter(Boolean))];
    const existingEmps = empNos.length
      ? await this.repo.find({
          where: { employeeNo: In(empNos), deletedAt: IsNull() },
          select: { id: true, employeeNo: true, firstName: true, lastName: true },
        })
      : [];
    const byNo = new Map(existingEmps.map((e) => [e.employeeNo.trim().toLowerCase(), e]));

    const projectCounts = new Map<string, { count: number; suggestion: string | null }>();
    let newCount = 0;
    let updateCount = 0;
    let warningCount = 0;
    let invalidCount = 0;

    const previewRows: DocxPreviewRow[] = parsed.rows.map((row) => {
      const pEntry = projectCounts.get(row.projectName) ?? { count: 0, suggestion: row.projectSuggestion };
      pEntry.count += 1;
      projectCounts.set(row.projectName, pEntry);

      const matched = row.employeeNo ? byNo.get(row.employeeNo.trim().toLowerCase()) : undefined;
      const hasErrors = row.errors.length > 0;
      const hasWarnings = row.warnings.length > 0;
      if (hasErrors) invalidCount++;
      if (hasWarnings) warningCount++;

      let action: DocxPreviewRow['action'] = 'new';
      if (hasErrors) action = 'warning';
      else if (matched) {
        action = 'update';
        updateCount++;
      } else {
        action = 'new';
        newCount++;
      }

      return {
        ...row,
        action,
        existingEmployeeId: matched?.id ?? null,
        existingEmployeeName: matched ? `${matched.firstName} ${matched.lastName ?? ''}`.trim() : null,
      };
    });

    const projects: DocxProjectMappingSuggestion[] = [...projectCounts.entries()].map(([sourceName, info]) => {
      const matched =
        this.matchDepartmentForProject(sourceName, depts) ??
        (info.suggestion ? this.matchDepartmentForProject(info.suggestion, depts) : null);
      return {
        sourceName,
        suggestedText: info.suggestion,
        rowCount: info.count,
        matchedDepartmentId: matched?.id ?? null,
        matchedDepartmentName: matched?.name ?? null,
      };
    });

    return {
      fileName: file.originalname,
      bannerLines: parsed.bannerLines,
      headersDetected: parsed.headersDetected,
      summary: {
        totalRows: parsed.totalTableRows,
        employeesCount: previewRows.length,
        newCount,
        updateCount,
        secondaryMergedCount: parsed.secondaryMergedCount,
        warningCount,
        invalidCount,
      },
      projects,
      rows: previewRows,
    };
  }

  private async ensureDepartmentForProject(
    manager: EntityManager,
    name: string,
    createdList: string[],
    cache: Map<string, Department>,
  ): Promise<Department> {
    const key = name.trim().toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;

    const existing = await manager
      .createQueryBuilder(Department, 'd')
      .where('LOWER(d.name) = :n', { n: key })
      .getOne();
    if (existing) {
      cache.set(key, existing);
      return existing;
    }

    const baseCode = name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, 10) || 'SITE';
    let code = baseCode;
    let suffix = 1;
    while (await manager.exists(Department, { where: { code } })) {
      code = `${baseCode.slice(0, 8)}${suffix++}`;
    }

    const created = await manager.save(
      Department,
      manager.create(Department, {
        code,
        name: name.trim(),
        isActive: true,
      }),
    );
    cache.set(key, created);
    createdList.push(created.name);
    return created;
  }

  private async ensureDesignation(
    manager: EntityManager,
    name: string,
    departmentId: string | null,
    cache: Map<string, Designation>,
  ): Promise<Designation | null> {
    const clean = name.trim();
    if (!clean) return null;
    const key = `${clean.toLowerCase()}::${departmentId ?? ''}`;
    const hit = cache.get(key);
    if (hit) return hit;

    const existing = await manager
      .createQueryBuilder(Designation, 'dg')
      .where('LOWER(dg.name) = :n', { n: clean.toLowerCase() })
      .getOne();
    if (existing) {
      cache.set(key, existing);
      return existing;
    }

    const created = await manager.save(
      Designation,
      manager.create(Designation, {
        name: clean,
        departmentId,
        isActive: true,
      }),
    );
    cache.set(key, created);
    return created;
  }

  async commitDocxImport(
    file: { buffer: Buffer; originalname: string },
    opts: DocxCommitOptions,
    actor: AuthUser,
    meta: RequestMeta,
  ): Promise<DocxCommitReport> {
    if (!/\.docx$/i.test(file.originalname)) {
      throw new BadRequestException('Please upload a Word (.docx) file');
    }
    let parsed;
    try {
      parsed = parseEmployeeDocxBuffer(file.buffer);
    } catch (err) {
      throw new BadRequestException((err as Error).message || 'Failed to parse .docx document');
    }

    const policy: DocxUpsertPolicy = ['skip', 'update', 'create'].includes(opts.upsertPolicy) ? opts.upsertPolicy : 'update';
    const defaultEmploymentType = opts.defaultEmploymentType || 'permanent';
    const defaultJoiningDate = opts.defaultJoiningDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.defaultJoiningDate)
      ? opts.defaultJoiningDate
      : new Date().toISOString().slice(0, 10);
    const projectMappings = opts.projectMappings ?? {};
    const applyTypos = !!opts.applyTypoSuggestions;

    const report: DocxCommitReport = {
      imported: 0,
      updated: 0,
      skipped: 0,
      mergedContacts: parsed.secondaryMergedCount,
      createdDepartments: [],
      errors: [],
    };

    const deptCache = new Map<string, Department>();
    const desigCache = new Map<string, Designation>();

    await this.dataSource.transaction(async (m) => {
      const existingDepts = await m.find(Department, { where: { isActive: true } });
      const deptById = new Map(existingDepts.map((d) => [d.id, d]));

      for (const row of parsed.rows) {
        if (row.errors.length > 0) {
          report.errors.push({ row: row.rowNumber, employeeNo: row.employeeNo || '—', message: row.errors.join('; ') });
          report.skipped++;
          continue;
        }

        try {
          const finalProject = applyTypos && row.projectSuggestion ? row.projectSuggestion : row.projectName;
          const finalDesigName = applyTypos && row.designationSuggestion ? row.designationSuggestion : row.designation;

          const mappingVal = projectMappings[row.projectName] ?? '';
          let dept: Department | null = null;
          if (mappingVal === '__create__') {
            dept = await this.ensureDepartmentForProject(m, finalProject, report.createdDepartments, deptCache);
          } else if (mappingVal && deptById.has(mappingVal)) {
            dept = deptById.get(mappingVal)!;
          }

          const desig = finalDesigName
            ? await this.ensureDesignation(m, finalDesigName, dept?.id ?? null, desigCache)
            : null;

          const existing = row.employeeNo
            ? await m
                .createQueryBuilder(Employee, 'e')
                .where('LOWER(e.employeeNo) = :no AND e.deletedAt IS NULL', { no: row.employeeNo.trim().toLowerCase() })
                .getOne()
            : null;

          if (existing) {
            if (policy === 'skip') {
              report.skipped++;
              continue;
            }
            if (policy === 'update') {
              const patch: Partial<Employee> = {
                firstName: row.firstName,
                lastName: row.lastName,
                phone: row.phone ?? existing.phone,
                secondaryPhone: row.secondaryPhone ?? existing.secondaryPhone,
                workLocation: finalProject,
                ...(dept ? { departmentId: dept.id } : {}),
                ...(desig ? { designationId: desig.id } : {}),
              };
              await m.update(Employee, existing.id, patch);
              await m.insert(EmployeeChange, {
                employeeId: existing.id,
                field: 'docxImport',
                oldValue: existing.phone ?? null,
                newValue: [row.phone, row.secondaryPhone].filter(Boolean).join(' / ') || 'updated',
                changedBy: actor.id,
                changedByEmail: actor.email,
              });
              report.updated++;
              continue;
            }
            // policy === 'create': generate a fresh sequence number instead of colliding on employeeNo
          }

          let employeeNo = row.employeeNo.trim();
          if (!employeeNo || (existing && policy === 'create')) {
            employeeNo = await this.nextEmployeeNo(m, null);
          }

          const newEmp = m.create(Employee, {
            employeeNo,
            firstName: row.firstName,
            lastName: row.lastName,
            phone: row.phone,
            secondaryPhone: row.secondaryPhone,
            departmentId: dept?.id ?? null,
            designationId: desig?.id ?? null,
            workLocation: finalProject,
            employmentType: defaultEmploymentType as Employee['employmentType'],
            status: EmployeeStatus.ACTIVE,
            joiningDate: defaultJoiningDate,
          });
          await m.save(Employee, newEmp);
          report.imported++;
        } catch (err) {
          report.errors.push({
            row: row.rowNumber,
            employeeNo: row.employeeNo || '—',
            message: (err as Error).message || 'Failed to save row',
          });
          report.skipped++;
        }
      }
    });

    await this.audit.log({
      action: 'employee.import.docx',
      actor,
      entity: 'employee',
      after: {
        file: file.originalname,
        policy,
        imported: report.imported,
        updated: report.updated,
        skipped: report.skipped,
        mergedContacts: report.mergedContacts,
        createdDepartments: report.createdDepartments.length,
        errors: report.errors.length,
      },
      meta,
    });
    return report;
  }
}
