import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as ExcelJS from 'exceljs';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { CryptoService } from '../../common/crypto/crypto.service';
import { toPage } from '../../common/dto/pagination.dto';
import { DataScope, EmployeeStatus } from '../../common/enums';
import { monthRange, today } from '../../common/hr';
import { AuthUser, RequestMeta } from '../../common/types';

import {
  CSV_MIME,
  DOCX_MIME,
  PDF_MIME,
  XLSX_MIME,
  buildCsv,
  buildLetterheadDocx,
  buildLetterheadPdf,
  buildPayrollWorkbook,
  buildPayslipPdf,
} from '../../export/letterhead/smartPropertiesPad';
import { AuditService } from '../audit/audit.service';
import { Grade } from '../designations/grade.entity';
import { EmployeeScopeService } from '../employees/employee-scope.service';
import { Employee } from '../employees/employee.entity';
import { AttendanceRecord, LeaveRequest, OvertimeRequest, OvertimeRule } from '../leave-attendance/leave-attendance.entity';
import { MovementLog } from '../movements/movement.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { SeparationRecord } from '../separation/separation.entity';
import {
  AssignSalaryStructureDto,
  BulkAssignSalaryDto,
  CreatePayRunDto,
  LetterheadQueryDto,
  ListPayRunsDto,
  ListPayslipsDto,
  ListStructuresDto,
  PayrollReportQueryDto,
  SaveGradeScaleDto,
  SavePayComponentDto,
  StructureItemInputDto,
  TransitionPayRunDto,
  UpdatePayComponentDto,
  UpdatePayrollSettingsDto,
  UpdatePayslipAdjustmentsDto,
  UpdatePayslipFormulaDto,
} from './payroll.dto';
import {
  GradeSalaryScale,
  PayComponent,
  PayRun,
  PayrollSetting,
  Payslip,
  PayslipItem,
  PayslipSnapshot,
  SalaryStructure,
  SalaryStructureItem,
} from './payroll.entity';
import {
  DEFAULT_PAYROLL_SETTINGS,
  PAY_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PayRunStatus,
  calculateSplPayroll,
  calculateStructureBreakdown,
  canTransitionPayRun,
  countWorkingDaysInMonth,
  formatMonthTitle,
  recalcPayslipTotals,
  round2,
  takaInWords,
} from './payroll.util';
import {
  ExportRunMeta,
  ExportSlipRecord,
  buildBeftnCsv,
  buildBeftnWorkbook,
  buildCashSalaryPdf,
  buildCashSalaryWorkbook,
  buildProjectWiseSalaryPdf,
  buildProjectWiseSalaryWorkbook,
} from './payroll-exports';

const empDisplayName = (e?: { firstName: string; lastName?: string | null } | null) =>
  e ? `${e.firstName} ${e.lastName ?? ''}`.trim() : '—';

const escLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

const TITLE_LABEL: Record<string, string> = {
  permanent: 'Permanent',
  probation: 'Probation',
  contractual: 'Contractual',
  part_time: 'Part-time',
  intern: 'Intern',
  active: 'Active',
  on_notice: 'On notice',
  separated: 'Separated',
  inactive: 'Inactive',
};

@Injectable()
export class PayrollService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(PayComponent) private readonly compRepo: Repository<PayComponent>,
    @InjectRepository(PayrollSetting) private readonly settingsRepo: Repository<PayrollSetting>,
    @InjectRepository(GradeSalaryScale) private readonly scaleRepo: Repository<GradeSalaryScale>,
    @InjectRepository(Grade) private readonly gradeRepo: Repository<Grade>,
    @InjectRepository(SalaryStructure) private readonly structRepo: Repository<SalaryStructure>,
    @InjectRepository(SalaryStructureItem) private readonly structItemRepo: Repository<SalaryStructureItem>,
    @InjectRepository(PayRun) private readonly runRepo: Repository<PayRun>,
    @InjectRepository(Payslip) private readonly slipRepo: Repository<Payslip>,
    @InjectRepository(PayslipItem) private readonly slipItemRepo: Repository<PayslipItem>,
    @InjectRepository(Employee) private readonly empRepo: Repository<Employee>,
    @InjectRepository(AttendanceRecord) private readonly attRepo: Repository<AttendanceRecord>,
    @InjectRepository(LeaveRequest) private readonly leaveRepo: Repository<LeaveRequest>,
    @InjectRepository(OvertimeRule) private readonly otRuleRepo: Repository<OvertimeRule>,
    @InjectRepository(OvertimeRequest) private readonly otReqRepo: Repository<OvertimeRequest>,
    @InjectRepository(MovementLog) private readonly movementRepo: Repository<MovementLog>,
    @InjectRepository(SeparationRecord) private readonly sepRepo: Repository<SeparationRecord>,
    private readonly scope: EmployeeScopeService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private assertOrgAccess(user: AuthUser) {
    if (user.scope === DataScope.OWN) {
      throw new ForbiddenException('Employees with self-service access can only view their own payslips');
    }
  }

  private safeDecrypt(enc: string | null | undefined): string | null {
    if (!enc) return null;
    try {
      return this.crypto.decrypt(enc);
    } catch {
      return null;
    }
  }

  private formatBankDisplay(enc: string | null | undefined, reveal: boolean): string | null {
    const plain = this.safeDecrypt(enc);
    if (!plain) return null;
    return reveal ? plain : this.crypto.mask(plain);
  }

  // ==================== Payroll Formula Settings ====================

  async getSettings(): Promise<PayrollSetting> {
    try {
      let row = await this.settingsRepo.findOne({ where: { id: 1 } });
      if (!row) {
        row = await this.settingsRepo.save(
          this.settingsRepo.create({ id: 1, ...DEFAULT_PAYROLL_SETTINGS }),
        );
      }
      return row;
    } catch {
      return { id: 1, ...DEFAULT_PAYROLL_SETTINGS, updatedAt: new Date() } as PayrollSetting;
    }
  }

  async updateSettings(dto: UpdatePayrollSettingsDto, actor: AuthUser, meta: RequestMeta): Promise<PayrollSetting> {
    this.assertOrgAccess(actor);
    const cur = await this.getSettings();
    const before = { ...cur };
    cur.monthDivisor = dto.monthDivisor;
    cur.basicPercent = dto.basicPercent;
    cur.houseRentPercent = dto.houseRentPercent;
    cur.medicalPercent = dto.medicalPercent;
    cur.pfPercent = dto.pfPercent;
    cur.beftnTxCode = dto.beftnTxCode.trim() || '22';
    const saved = await this.settingsRepo.save(cur);
    await this.audit.log({ action: 'payroll.settings.update', actor, entity: 'payroll_settings', entityId: '1', before, after: { ...saved }, meta });
    return saved;
  }

  // ==================== Pay Components ====================

  async listComponents(includeInactive = true) {
    return this.compRepo.find({
      where: includeInactive ? {} : { isActive: true },
      order: { category: 'ASC', sortOrder: 'ASC', name: 'ASC' },
    });
  }

  async createComponent(dto: SavePayComponentDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    if (await this.compRepo.exists({ where: { code: dto.code } })) {
      throw new ConflictException(`Pay component code "${dto.code}" already exists`);
    }
    const created = await this.compRepo.save(
      this.compRepo.create({
        code: dto.code,
        name: dto.name.trim(),
        category: dto.category,
        calcType: dto.calcType,
        defaultValue: dto.defaultValue,
        percentBase: dto.calcType === 'percentage' ? dto.percentBase ?? 'basic' : null,
        isTaxable: dto.isTaxable ?? dto.category === 'earning',
        isSystem: false,
        sortOrder: dto.sortOrder ?? (dto.category === 'earning' ? 80 : 180),
        isActive: dto.isActive ?? true,
        description: dto.description ?? null,
      }),
    );
    await this.audit.log({ action: 'payroll.component.create', actor, entity: 'pay_component', entityId: created.id, after: { ...created }, meta });
    return created;
  }

  async updateComponent(id: string, dto: UpdatePayComponentDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const cur = await this.compRepo.findOne({ where: { id } });
    if (!cur) throw new NotFoundException('Pay component not found');
    const before = { ...cur };
    if (dto.name !== undefined) cur.name = dto.name.trim();
    if (dto.calcType !== undefined) cur.calcType = dto.calcType;
    if (dto.defaultValue !== undefined) cur.defaultValue = dto.defaultValue;
    if (dto.percentBase !== undefined) cur.percentBase = cur.calcType === 'percentage' ? dto.percentBase ?? 'basic' : null;
    if (cur.calcType === 'fixed') cur.percentBase = null;
    if (dto.isTaxable !== undefined) cur.isTaxable = dto.isTaxable;
    if (dto.sortOrder !== undefined) cur.sortOrder = dto.sortOrder;
    if (dto.isActive !== undefined) cur.isActive = dto.isActive;
    if (dto.description !== undefined) cur.description = dto.description ?? null;
    const saved = await this.compRepo.save(cur);
    await this.audit.log({ action: 'payroll.component.update', actor, entity: 'pay_component', entityId: id, before, after: { ...saved }, meta });
    return saved;
  }

  async deleteComponent(id: string, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const cur = await this.compRepo.findOne({ where: { id } });
    if (!cur) throw new NotFoundException('Pay component not found');
    if (cur.isSystem) throw new BadRequestException('System pay components cannot be deleted; deactivate them instead');
    const used = await this.structItemRepo.exists({ where: { componentId: id } });
    if (used) throw new ConflictException('Pay component is used in employee salary structures; deactivate it instead');
    await this.compRepo.delete(id);
    await this.audit.log({ action: 'payroll.component.delete', actor, entity: 'pay_component', entityId: id, before: { ...cur }, meta });
  }

  // ==================== Grade Salary Scales ====================

  async listGradeScales() {
    const [grades, scales] = await Promise.all([
      this.gradeRepo.find({ where: { isActive: true }, order: { level: 'ASC' } }),
      this.scaleRepo.find(),
    ]);
    const byGrade = new Map(scales.map((s) => [s.gradeId, s]));
    return grades.map((g) => ({
      grade: g,
      scale: byGrade.get(g.id) ?? null,
    }));
  }

  async upsertGradeScale(gradeId: string, dto: SaveGradeScaleDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const grade = await this.gradeRepo.findOne({ where: { id: gradeId } });
    if (!grade) throw new NotFoundException('Grade not found');
    let cur = await this.scaleRepo.findOne({ where: { gradeId } });
    if (!cur) {
      cur = this.scaleRepo.create({ gradeId, ...dto, pfPercent: dto.pfPercent ?? 0, taxPercent: dto.taxPercent ?? 0, notes: dto.notes ?? null });
    } else {
      cur.defaultGross = dto.defaultGross;
      cur.basicPercent = dto.basicPercent;
      cur.houseRentPercent = dto.houseRentPercent;
      cur.medicalPercent = dto.medicalPercent;
      cur.conveyanceFixed = dto.conveyanceFixed;
      cur.pfPercent = dto.pfPercent ?? cur.pfPercent;
      cur.taxPercent = dto.taxPercent ?? cur.taxPercent;
      cur.notes = dto.notes ?? null;
    }
    const saved = await this.scaleRepo.save(cur);
    await this.audit.log({ action: 'payroll.grade_scale.save', actor, entity: 'grade_salary_scale', entityId: saved.id, after: { ...saved }, meta });
    return { grade, scale: saved };
  }

  // ==================== Salary Structures ====================

  private async resolveStructureItems(grossSalary: number, rawItems: StructureItemInputDto[]) {
    const compIds = [...new Set(rawItems.map((i) => i.componentId))];
    const comps = await this.compRepo.find({ where: { id: In(compIds) } });
    const byId = new Map(comps.map((c) => [c.id, c]));
    const missing = compIds.filter((id) => !byId.has(id));
    if (missing.length) throw new BadRequestException(`Unknown pay component(s): ${missing.join(', ')}`);

    return calculateStructureBreakdown(
      grossSalary,
      rawItems.map((i) => {
        const c = byId.get(i.componentId)!;
        return {
          componentId: c.id,
          code: c.code,
          name: c.name,
          category: c.category,
          calcType: i.calcType,
          rateOrAmount: i.rateOrAmount,
          percentBase: i.calcType === 'percentage' ? i.percentBase ?? 'basic' : null,
          isTaxable: i.isTaxable ?? c.isTaxable,
          sortOrder: c.sortOrder,
        };
      }),
    );
  }

  private decorateStructure(s: SalaryStructure) {
    const items = [...(s.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
    return {
      id: s.id,
      employeeId: s.employeeId,
      employee: s.employee
        ? {
            id: s.employee.id,
            employeeNo: s.employee.employeeNo,
            name: empDisplayName(s.employee),
            email: s.employee.workEmail,
            status: s.employee.status,
            employmentType: s.employee.employmentType,
            business: s.employee.business ? { id: s.employee.business.id, code: s.employee.business.code, name: s.employee.business.name } : null,
            department: s.employee.department ? { id: s.employee.department.id, name: s.employee.department.name } : null,
            designation: s.employee.designation ? { id: s.employee.designation.id, name: s.employee.designation.name } : null,
            grade: s.employee.grade ? { id: s.employee.grade.id, code: s.employee.grade.code, name: s.employee.grade.name } : null,
          }
        : null,
      grossSalary: round2(s.grossSalary),
      basicSalary: round2(s.basicSalary),
      totalAllowances: round2(s.totalAllowances),
      totalDeductions: round2(s.totalDeductions),
      netSalary: round2(s.netSalary),
      paymentMethod: s.paymentMethod,
      effectiveFrom: s.effectiveFrom,
      effectiveTo: s.effectiveTo,
      isActive: s.isActive,
      notes: s.notes,
      items: items.map((i) => ({
        id: i.id,
        componentId: i.componentId,
        code: i.code,
        name: i.name,
        category: i.category,
        calcType: i.calcType,
        rateOrAmount: round2(i.rateOrAmount),
        percentBase: i.percentBase,
        computedAmount: round2(i.computedAmount),
        isTaxable: i.isTaxable,
        sortOrder: i.sortOrder,
      })),
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }

  async listStructures(q: ListStructuresDto, user: AuthUser) {
    this.assertOrgAccess(user);
    const qb = this.empRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.business', 'biz')
      .leftJoinAndSelect('e.department', 'dept')
      .leftJoinAndSelect('e.designation', 'desig')
      .leftJoinAndSelect('e.grade', 'grd')
      .where('e.deletedAt IS NULL');

    await this.scope.apply(qb, 'e', user);
    if (q.businessId) qb.andWhere('e.businessId = :bid', { bid: q.businessId });
    if (q.departmentId) qb.andWhere('e.departmentId = :did', { did: q.departmentId });
    if (q.employmentType) qb.andWhere('e.employmentType = :et', { et: q.employmentType });
    if (q.status) qb.andWhere('e.status = :st', { st: q.status });
    if (q.search) {
      const t = `%${escLike(q.search)}%`;
      qb.andWhere('(e.firstName ILIKE :t OR e.lastName ILIKE :t OR e.employeeNo ILIKE :t OR e.workEmail ILIKE :t)', { t });
    }

    const [employees, total] = await qb
      .orderBy('e.employeeNo', 'ASC')
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();

    const empIds = employees.map((e) => e.id);
    const structs = empIds.length
      ? await this.structRepo.find({
          where: { employeeId: In(empIds), isActive: true },
          relations: { items: true },
        })
      : [];
    const byEmp = new Map(structs.map((s) => [s.employeeId, s]));

    const rows = employees.map((e) => {
      const s = byEmp.get(e.id);
      return {
        employee: {
          id: e.id,
          employeeNo: e.employeeNo,
          name: empDisplayName(e),
          email: e.workEmail,
          status: e.status,
          employmentType: e.employmentType,
          defaultSalary: Number(e.defaultSalary || 0),
          defaultCashAmount: Number(e.defaultCashAmount || 0),
          defaultIncomeTax: Number(e.defaultIncomeTax || 0),
          pfEnabled: !!e.pfEnabled,
          business: e.business ? { id: e.business.id, code: e.business.code, name: e.business.name } : null,
          department: e.department ? { id: e.department.id, name: e.department.name } : null,
          designation: e.designation ? { id: e.designation.id, name: e.designation.name } : null,
          grade: e.grade ? { id: e.grade.id, code: e.grade.code, name: e.grade.name } : null,
        },
        structure: s ? this.decorateStructure({ ...s, employee: e }) : null,
      };
    });

    return toPage(rows, total, q.page, q.limit);
  }

  async getEmployeeStructureHistory(employeeId: string, user: AuthUser) {
    this.assertOrgAccess(user);
    const qb = this.empRepo.createQueryBuilder('e').where('e.id = :id AND e.deletedAt IS NULL', { id: employeeId });
    await this.scope.apply(qb, 'e', user);
    if (!(await qb.getOne())) throw new NotFoundException('Employee not found');
    const list = await this.structRepo.find({
      where: { employeeId },
      relations: { items: true },
      order: { effectiveFrom: 'DESC', createdAt: 'DESC' },
    });
    return list.map((s) => this.decorateStructure(s));
  }

  async assignStructure(dto: AssignSalaryStructureDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const qb = this.empRepo.createQueryBuilder('e').where('e.id = :id AND e.deletedAt IS NULL', { id: dto.employeeId });
    await this.scope.apply(qb, 'e', actor);
    const emp = await qb.getOne();
    if (!emp) throw new NotFoundException('Employee not found');

    const calc = await this.resolveStructureItems(dto.grossSalary, dto.items);

    const savedId = await this.ds.transaction(async (m) => {
      // Close previously active structures cleanly
      await m.update(SalaryStructure, { employeeId: emp.id, isActive: true }, { isActive: false, effectiveTo: dto.effectiveFrom });
      const st = await m.save(
        SalaryStructure,
        m.create(SalaryStructure, {
          employeeId: emp.id,
          grossSalary: calc.grossSalary,
          basicSalary: calc.basicSalary,
          totalAllowances: calc.totalAllowances,
          totalDeductions: calc.totalDeductions,
          netSalary: calc.netSalary,
          paymentMethod: dto.paymentMethod,
          effectiveFrom: dto.effectiveFrom,
          effectiveTo: null,
          isActive: true,
          notes: dto.notes ?? null,
          createdBy: actor.id,
        }),
      );
      await m.save(
        SalaryStructureItem,
        calc.items.map((it) => m.create(SalaryStructureItem, { ...it, structureId: st.id })),
      );
      return st.id;
    });

    await this.audit.log({
      action: 'payroll.structure.assign',
      actor,
      entity: 'salary_structure',
      entityId: savedId,
      after: { employeeNo: emp.employeeNo, grossSalary: calc.grossSalary, netSalary: calc.netSalary, effectiveFrom: dto.effectiveFrom },
      meta,
    });

    const full = await this.structRepo.findOne({
      where: { id: savedId },
      relations: { items: true, employee: { business: true, department: true, designation: true, grade: true } },
    });
    return this.decorateStructure(full!);
  }

  async bulkAssignStructures(dto: BulkAssignSalaryDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const qb = this.empRepo.createQueryBuilder('e').where('e.deletedAt IS NULL AND e.status != :inact', { inact: EmployeeStatus.INACTIVE });
    await this.scope.apply(qb, 'e', actor);

    if (dto.employeeIds?.length) qb.andWhere('e.id IN (:...ids)', { ids: dto.employeeIds });
    else {
      if (dto.departmentId) qb.andWhere('e.departmentId = :did', { did: dto.departmentId });
      if (dto.gradeId) qb.andWhere('e.gradeId = :gid', { gid: dto.gradeId });
    }
    const targets = await qb.getMany();
    if (!targets.length) throw new BadRequestException('No eligible employees matched your selection');

    const calc = await this.resolveStructureItems(dto.grossSalary, dto.items);

    await this.ds.transaction(async (m) => {
      for (const emp of targets) {
        await m.update(SalaryStructure, { employeeId: emp.id, isActive: true }, { isActive: false, effectiveTo: dto.effectiveFrom });
        const st = await m.save(
          SalaryStructure,
          m.create(SalaryStructure, {
            employeeId: emp.id,
            grossSalary: calc.grossSalary,
            basicSalary: calc.basicSalary,
            totalAllowances: calc.totalAllowances,
            totalDeductions: calc.totalDeductions,
            netSalary: calc.netSalary,
            paymentMethod: dto.paymentMethod,
            effectiveFrom: dto.effectiveFrom,
            effectiveTo: null,
            isActive: true,
            notes: dto.notes ?? 'Bulk assignment',
            createdBy: actor.id,
          }),
        );
        await m.save(
          SalaryStructureItem,
          calc.items.map((it) => m.create(SalaryStructureItem, { ...it, structureId: st.id })),
        );
      }
    });

    await this.audit.log({
      action: 'payroll.structure.bulk_assign',
      actor,
      entity: 'salary_structure',
      after: { count: targets.length, grossSalary: calc.grossSalary, effectiveFrom: dto.effectiveFrom },
      meta,
    });
    return { assigned: targets.length, grossSalary: calc.grossSalary, netSalary: calc.netSalary };
  }

  // ==================== Pay Runs & Integration ====================

  async overview() {
    const [latestRuns, activeStructures, activeEmployees, componentCount, committedDeptRows, latestMonthDeptRows] =
      await Promise.all([
        this.runRepo.find({ order: { month: 'DESC', createdAt: 'DESC' }, take: 6, relations: { business: true, department: true } }),
        this.structRepo
          .createQueryBuilder('st')
          .innerJoin('st.employee', 'e', 'e.deletedAt IS NULL')
          .where('st.isActive = true')
          .getMany(),
        this.empRepo.count({ where: { status: EmployeeStatus.ACTIVE, deletedAt: IsNull() } }),
        this.compRepo.count({ where: { isActive: true } }),
        this.ds.query<{ department: string; employee_count: number; committed_amount: string }[]>(`
          SELECT
            COALESCE(d.name, 'Unassigned') AS department,
            COUNT(DISTINCT e.id)::int AS employee_count,
            COALESCE(SUM(COALESCE(NULLIF(st.net_salary, 0), e.default_salary, 0)), 0)::numeric AS committed_amount
          FROM employees e
          LEFT JOIN departments d ON d.id = e.department_id
          LEFT JOIN salary_structures st ON st.employee_id = e.id AND st.is_active = true
          WHERE e.deleted_at IS NULL AND e.status IN ('active', 'on_notice')
          GROUP BY COALESCE(d.name, 'Unassigned')
          HAVING COALESCE(SUM(COALESCE(NULLIF(st.net_salary, 0), e.default_salary, 0)), 0) > 0
          ORDER BY committed_amount DESC
        `),
        this.ds.query<{ department: string; disbursed: string; pending: string; total_net: string }[]>(`
          SELECT
            COALESCE(NULLIF(TRIM(p.snapshot->>'department'), ''), d.name, 'Unassigned') AS department,
            COALESCE(SUM(CASE WHEN p.pay_status IN ('paid', 'locked') THEN p.net_pay ELSE 0 END), 0)::numeric AS disbursed,
            COALESCE(SUM(CASE WHEN p.pay_status NOT IN ('paid', 'locked') THEN p.net_pay ELSE 0 END), 0)::numeric AS pending,
            COALESCE(SUM(p.net_pay), 0)::numeric AS total_net
          FROM payslips p
          INNER JOIN employees e ON e.id = p.employee_id AND e.deleted_at IS NULL
          LEFT JOIN departments d ON d.id = e.department_id
          INNER JOIN pay_runs pr ON pr.id = p.pay_run_id
          WHERE pr.month = (SELECT MAX(month) FROM pay_runs)
          GROUP BY COALESCE(NULLIF(TRIM(p.snapshot->>'department'), ''), d.name, 'Unassigned')
          ORDER BY total_net DESC
        `),
      ]);

    const monthlyCommittedGross = round2(activeStructures.reduce((s, x) => s + Number(x.grossSalary || 0), 0));
    const committedFromStructures = round2(activeStructures.reduce((s, x) => s + Number(x.netSalary || 0), 0));
    const committedFromDepts = round2(committedDeptRows.reduce((s, r) => s + Number(r.committed_amount || 0), 0));
    const monthlyCommittedNet = committedFromStructures > 0 ? committedFromStructures : committedFromDepts;
    const pendingRuns = latestRuns.filter((r) => r.status === 'draft' || r.status === 'under_review').length;

    const deptMap = new Map<string, { department: string; amount: number; disbursed: number; pending: number; employeeCount: number }>();
    for (const r of committedDeptRows) {
      const amt = round2(Number(r.committed_amount || 0));
      deptMap.set(r.department, {
        department: r.department,
        amount: amt,
        disbursed: 0,
        pending: amt,
        employeeCount: Number(r.employee_count || 0),
      });
    }
    if (latestMonthDeptRows.length > 0) {
      for (const r of latestMonthDeptRows) {
        const disbursed = round2(Number(r.disbursed || 0));
        const pending = round2(Number(r.pending || 0));
        const total = round2(Number(r.total_net || disbursed + pending));
        const prev = deptMap.get(r.department);
        deptMap.set(r.department, {
          department: r.department,
          amount: total,
          disbursed,
          pending,
          employeeCount: prev?.employeeCount ?? 0,
        });
      }
    }
    const departmentSalaries = [...deptMap.values()]
      .filter((d) => d.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);

    const latestRunMonth = latestRuns[0]?.month ?? null;
    const payrollTotal = latestMonthDeptRows.length > 0
      ? round2(latestMonthDeptRows.reduce((s, r) => s + Number(r.total_net || 0), 0))
      : monthlyCommittedNet;

    return {
      activeEmployees,
      assignedStructures: activeStructures.length,
      componentCount,
      monthlyCommittedGross,
      monthlyCommittedNet,
      payrollTotal,
      latestRunMonth,
      pendingRuns,
      latestRun: latestRuns[0] ?? null,
      departmentSalaries,
    };
  }

  async listPayRuns(q: ListPayRunsDto, user: AuthUser) {
    this.assertOrgAccess(user);
    const qb = this.runRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.business', 'biz')
      .leftJoinAndSelect('r.department', 'dept');
    if (q.month) qb.andWhere('r.month = :m', { m: q.month });
    if (q.businessId) qb.andWhere('r.businessId = :bid', { bid: q.businessId });
    if (q.departmentId) qb.andWhere('r.departmentId = :did', { did: q.departmentId });
    if (q.status) qb.andWhere('r.status = :st', { st: q.status });
    if (q.sheetType === 'beftn') {
      qb.andWhere('r.runNo LIKE :stPrefix', { stPrefix: 'PR-BEFTN-%' });
    } else if (q.sheetType === 'cash') {
      qb.andWhere('r.runNo LIKE :stPrefix', { stPrefix: 'PR-CASH-%' });
    } else if (q.sheetType === 'project_wise') {
      qb.andWhere('(r.runNo LIKE :p1 OR (r.runNo NOT LIKE :p2 AND r.runNo NOT LIKE :p3))', {
        p1: 'PR-PROJ-%',
        p2: 'PR-BEFTN-%',
        p3: 'PR-CASH-%',
      });
    }

    const [rows, total] = await qb
      .orderBy('r.month', 'DESC')
      .addOrderBy('r.createdAt', 'DESC')
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();
    return toPage(rows, total, q.page, q.limit);
  }

  async getPayRun(id: string, user: AuthUser) {
    this.assertOrgAccess(user);
    const run = await this.runRepo.findOne({
      where: { id },
      relations: { business: true, department: true },
    });
    if (!run) throw new NotFoundException('Pay run not found');

    const slips = await this.slipRepo
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.employee', 'e', 'e.deletedAt IS NULL')
      .addSelect('e.bankAccountNumberEncrypted')
      .leftJoinAndSelect('s.items', 'it')
      .where('s.payRunId = :rid', { rid: id })
      .orderBy('s.payslipNo', 'ASC')
      .getMany();

    const decorated = slips.map((s) => this.decoratePayslip(s, user.permissions.includes('employee:view-sensitive')));
    const totalGross = round2(decorated.reduce((sum, x) => sum + Number(x.grossEarnings || 0), 0));
    const totalDeductions = round2(decorated.reduce((sum, x) => sum + Number(x.totalDeductions || 0), 0));
    const totalNet = round2(decorated.reduce((sum, x) => sum + Number(x.netPay || 0), 0));
    const totalCash = round2(decorated.reduce((sum, x) => sum + Number(x.cashAmount || 0), 0));
    const totalBank = round2(decorated.reduce((sum, x) => sum + Number(x.bankAmount || 0), 0));
    const totalPfContribution = round2(decorated.reduce((sum, x) => sum + Number(x.pfEmployerContribution || 0), 0));

    return {
      ...run,
      employeeCount: decorated.length,
      totalGross,
      totalDeductions,
      totalNet,
      totalCash,
      totalBank,
      totalPfContribution,
      payslips: decorated,
    };
  }

  async createPayRun(dto: CreatePayRunDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const { from, to, month } = monthRange(dto.month);
    const workingDays = dto.workingDays ?? countWorkingDaysInMonth(month, [5, 6]);
    const settings = await this.getSettings();
    const monthDivisor = dto.monthDivisor ?? settings.monthDivisor ?? 30;
    const includeOnNotice = dto.includeOnNotice !== false;
    const includeSeparated = dto.includeSeparatedSettlement !== false;
    const includeConveyance = dto.includeConveyance !== false;
    const conveyanceTaxable = !!dto.conveyanceTaxable;

    // Fetch eligible employees (excluding Inactive by default)
    const allowedStatuses: EmployeeStatus[] = [EmployeeStatus.ACTIVE];
    if (includeOnNotice) allowedStatuses.push(EmployeeStatus.ON_NOTICE);
    if (includeSeparated) allowedStatuses.push(EmployeeStatus.SEPARATED);

    const qb = this.empRepo
      .createQueryBuilder('e')
      .addSelect('e.bankAccountNumberEncrypted')
      .leftJoinAndSelect('e.business', 'biz')
      .leftJoinAndSelect('e.department', 'dept')
      .leftJoinAndSelect('e.designation', 'desig')
      .leftJoinAndSelect('e.grade', 'grd')
      .where('e.deletedAt IS NULL')
      .andWhere('e.status IN (:...statuses)', { statuses: allowedStatuses });

    await this.scope.apply(qb, 'e', actor);
    if (dto.businessId) qb.andWhere('e.businessId = :bid', { bid: dto.businessId });
    if (dto.departmentId) qb.andWhere('e.departmentId = :did', { did: dto.departmentId });
    const employees = await qb.orderBy('e.employeeNo', 'ASC').getMany();
    if (!employees.length) {
      throw new BadRequestException('No eligible employees found for the selected business/department filters');
    }

    const empIds = employees.map((e) => e.id);

    // Pull active structures + cross-module integration records in parallel
    const [structures, attRows, unpaidLeaves, otRules, otReqs, movements, separations, comps] = await Promise.all([
      this.structRepo.find({ where: { employeeId: In(empIds), isActive: true }, relations: { items: true } }),
      this.attRepo
        .createQueryBuilder('a')
        .where('a.employeeId IN (:...empIds) AND a.date BETWEEN :from AND :to', { empIds, from, to })
        .getMany(),
      this.leaveRepo
        .createQueryBuilder('l')
        .where('l.employeeId IN (:...empIds) AND l.status = :st AND l.type = :tp AND l.fromDate <= :to AND l.toDate >= :from', {
          empIds,
          st: 'approved',
          tp: 'unpaid',
          from,
          to,
        })
        .getMany(),
      this.otRuleRepo.find({ where: { isActive: true } }),
      this.otReqRepo
        .createQueryBuilder('o')
        .where('o.employeeId IN (:...empIds) AND o.status = :st AND o.date BETWEEN :from AND :to', { empIds, st: 'approved', from, to })
        .getMany(),
      includeConveyance
        ? this.movementRepo
            .createQueryBuilder('m')
            .where('m.employeeId IN (:...empIds) AND m.logDate BETWEEN :from AND :to', { empIds, from, to })
            .getMany()
        : Promise.resolve([]),
      this.sepRepo
        .createQueryBuilder('s')
        .where('s.employeeId IN (:...empIds) AND s.status IN (:...sts)', { empIds, sts: ['submitted', 'accepted', 'completed'] })
        .getMany(),
      this.compRepo.find(),
    ]);

    const compByCode = new Map(comps.map((c) => [c.code, c]));
    const structByEmp = new Map(structures.map((s) => [s.employeeId, s]));
    const sepByEmp = new Set(separations.map((s) => s.employeeId));
    const defaultOtRule = otRules.find((r) => !r.employmentType) ?? otRules[0] ?? null;

    // Filter out separated employees who had no active separation record inside this month
    const eligibleEmployees = employees.filter((e) => {
      if (e.status === EmployeeStatus.SEPARATED) {
        return separations.some((s) => s.employeeId === e.id && s.lastWorkingDate >= from && s.lastWorkingDate <= to);
      }
      return true;
    });

    const withStruct = eligibleEmployees.filter((e) => structByEmp.has(e.id) || Number(e.defaultSalary || 0) > 0);
    if (!withStruct.length) {
      throw new BadRequestException('None of the matching employees have an active Salary Structure or Default Salary set yet');
    }

    // Generate unique run number scoped by sheet type
    const sheetType = dto.sheetType ?? 'project_wise';
    const includeAllAsCash = sheetType === 'cash' && !!dto.includeAllAsCash;
    const cashSplitMap = new Map(
      (dto.cashSplits ?? []).map((cs) => [cs.employeeId, round2(cs.cashAmount)]),
    );
    const hasExplicitCashSplits = sheetType === 'cash' && cashSplitMap.size > 0;
    const prefixMap = { beftn: 'PR-BEFTN', cash: 'PR-CASH', project_wise: 'PR-PROJ' } as const;
    const tagMap = { beftn: 'B', cash: 'C', project_wise: 'P' } as const;
    const runPrefix = `${prefixMap[sheetType]}-${month}-`;
    const existingRuns = await this.runRepo.find({ where: { month }, select: { runNo: true } });
    let maxSeq = 0;
    for (const r of existingRuns) {
      const mSeq = r.runNo.match(/-(\d+)$/);
      if (mSeq) maxSeq = Math.max(maxSeq, Number(mSeq[1]));
    }
    const nextSeq = maxSeq + 1;
    const runNo = `${runPrefix}${String(nextSeq).padStart(3, '0')}`;
    const compactMonth = month.replace('-', '');
    const slipPrefix = `PS-${tagMap[sheetType]}-${compactMonth}-${String(nextSeq).padStart(2, '0')}`;

    let createdCount = 0;
    const createdRunId = await this.ds.transaction(async (m) => {
      const run = await m.save(
        PayRun,
        m.create(PayRun, {
          runNo,
          month,
          businessId: dto.businessId ?? null,
          departmentId: dto.departmentId ?? null,
          status: 'draft',
          paymentDate: dto.paymentDate ?? null,
          workingDays,
          monthDivisor,
          includeOnNotice,
          includeSeparatedSettlement: includeSeparated,
          includeConveyance,
          conveyanceTaxable,
          notes: dto.notes ?? null,
          createdBy: actor.id,
        }),
      );

      let totalGross = 0;
      let totalDeductions = 0;
      let totalNet = 0;
      let totalCash = 0;
      let totalBank = 0;
      let totalPfContribution = 0;
      let seq = 1;

      for (const emp of withStruct) {
        const st = structByEmp.get(emp.id);
        const empAtt = attRows.filter((a) => a.employeeId === emp.id);
        const empLeave = unpaidLeaves.filter((l) => l.employeeId === emp.id);
        const empOtReqs = otReqs.filter((o) => o.employeeId === emp.id);
        const empMoves = movements.filter((mv) => mv.employeeId === emp.id);

        const presentDays = round2(
          empAtt.reduce((s, a) => {
            if (a.status === 'present' || a.status === 'late') return s + 1;
            if (a.status === 'half_day') return s + 0.5;
            return s;
          }, 0),
        );
        const weekendHolidayDays = round2(empAtt.filter((a) => a.status === 'weekend' || a.status === 'holiday').length);
        const leaveEnjoyDays = round2(empAtt.filter((a) => a.status === 'on_leave').length);
        const absentDays = round2(empAtt.filter((a) => a.status === 'absent').length);
        const lateDays = empAtt.filter((a) => (a.status === 'late' || a.lateMinutes > 0) && !a.isExempt).length;
        const unpaidLeaveDays = round2(empLeave.reduce((s, l) => s + Number(l.days || 0), 0));
        const attOtHours = empAtt.reduce((s, a) => s + Number(a.overtimeHours || 0), 0);
        const reqOtHours = empOtReqs.reduce((s, o) => s + Number(o.hours || 0), 0);
        const overtimeHours = round2(Math.max(attOtHours, reqOtHours));
        const conveyanceAmount = round2(empMoves.reduce((s, mv) => s + Number(mv.totalAmount || 0), 0));

        const matchedOtRule = otRules.find((r) => r.employmentType === emp.employmentType) ?? defaultOtRule;
        const latePenaltyDays =
          matchedOtRule && matchedOtRule.lateDeductionType === 'salary' && matchedOtRule.lateThresholdCount > 0
            ? Math.floor(lateDays / matchedOtRule.lateThresholdCount) * Number(matchedOtRule.lateDeductionDays || 1)
            : 0;
        const payableDays = Math.max(0, round2(monthDivisor - absentDays - unpaidLeaveDays - latePenaltyDays));

        const baseSalary = Number(emp.defaultSalary || 0) > 0 ? Number(emp.defaultSalary) : Number(st?.grossSalary || 0);
        const pfEnabled = !!emp.pfEnabled || !!st?.items?.some((i) => i.code === 'PF' && Number(i.computedAmount) > 0);
        const hasSplitOverride = cashSplitMap.has(emp.id);
        const defaultCash = hasSplitOverride ? cashSplitMap.get(emp.id)! : Number(emp.defaultCashAmount || 0);
        const defaultTax = Number(emp.defaultIncomeTax || 0) > 0
          ? Number(emp.defaultIncomeTax)
          : Number(st?.items?.find((i) => i.code === 'TAX')?.computedAmount || 0);
        const defaultLoan = Number(st?.items?.find((i) => i.code === 'LOAN')?.computedAmount || 0);

        const calc = calculateSplPayroll(
          {
            salary: baseSalary,
            payableDays,
            conveyance: includeConveyance ? conveyanceAmount : 0,
            pfEnabled,
            loanAdvance: defaultLoan,
            incomeTax: defaultTax,
            cashAmount: defaultCash,
          },
          { ...settings, monthDivisor },
        );

        const isFinalSettlement = emp.status === EmployeeStatus.ON_NOTICE || emp.status === EmployeeStatus.SEPARATED || sepByEmp.has(emp.id);
        const flags: string[] = [];
        if (emp.employmentType === 'probation') flags.push('probation');
        if (emp.status === EmployeeStatus.ON_NOTICE) flags.push('on_notice');
        if (emp.status === EmployeeStatus.SEPARATED) flags.push('separated');
        if (isFinalSettlement) flags.push('final_settlement');

        const lineItems: Partial<PayslipItem>[] = [
          { componentId: compByCode.get('BASIC')?.id ?? null, code: 'BASIC', name: 'Basic Salary', category: 'earning', amount: calc.basic, isTaxable: true, source: 'structure', note: `${settings.basicPercent}% of (${calc.salary}/${monthDivisor}×${payableDays})`, sortOrder: 10 },
          { componentId: compByCode.get('HRA')?.id ?? null, code: 'HRA', name: 'House Rent Allowance', category: 'earning', amount: calc.houseRent, isTaxable: true, source: 'structure', note: `${settings.houseRentPercent}%`, sortOrder: 20 },
          { componentId: compByCode.get('MED')?.id ?? null, code: 'MED', name: 'Medical Allowance', category: 'earning', amount: calc.medical, isTaxable: false, source: 'structure', note: `${settings.medicalPercent}%`, sortOrder: 30 },
        ];
        if (calc.conveyance > 0) {
          lineItems.push({ componentId: compByCode.get('CONV')?.id ?? null, code: 'CONV', name: 'Conveyance', category: 'earning', amount: calc.conveyance, isTaxable: conveyanceTaxable, source: 'conveyance', note: conveyanceTaxable ? 'Taxable' : 'Non-taxable', sortOrder: 40 });
        }
        if (overtimeHours > 0) {
          const otAmt = round2(overtimeHours * (calc.basic / Math.max(1, workingDays * 8)) * Number(matchedOtRule?.weekdayRate ?? 1.5));
          if (otAmt > 0) {
            lineItems.push({ componentId: compByCode.get('OT')?.id ?? null, code: 'OT', name: 'Overtime', category: 'earning', amount: otAmt, isTaxable: true, source: 'overtime', note: `${overtimeHours} hrs`, sortOrder: 50 });
          }
        }
        if (calc.pfEmployee > 0) {
          lineItems.push({ componentId: compByCode.get('PF')?.id ?? null, code: 'PF', name: `Provident Fund (${settings.pfPercent}%)`, category: 'deduction', amount: calc.pfEmployee, isTaxable: false, source: 'structure', note: `Matched by company: ${calc.pfEmployerContribution}`, sortOrder: 120 });
        }
        if (calc.loanAdvance > 0) {
          lineItems.push({ componentId: compByCode.get('LOAN')?.id ?? null, code: 'LOAN', name: 'Loan & Advance', category: 'deduction', amount: calc.loanAdvance, isTaxable: false, source: 'structure', note: null, sortOrder: 130 });
        }
        if (calc.incomeTax > 0) {
          lineItems.push({ componentId: compByCode.get('TAX')?.id ?? null, code: 'TAX', name: 'Income Tax / AIT', category: 'deduction', amount: calc.incomeTax, isTaxable: false, source: 'structure', note: null, sortOrder: 110 });
        }

        const totals = recalcPayslipTotals(lineItems as { category: 'earning' | 'deduction'; amount: number }[]);
        let cashAmount = calc.cashAmount;
        if (includeAllAsCash && !hasSplitOverride) {
          cashAmount = totals.netPay;
        } else if (st?.paymentMethod === 'cash' && cashAmount === 0 && !hasSplitOverride) {
          cashAmount = totals.netPay;
        }

        if (cashAmount > totals.netPay) {
          throw new BadRequestException(
            `Cash amount (${round2(cashAmount)}) for ${emp.employeeNo} cannot exceed Net Payable (${round2(totals.netPay)})`,
          );
        }

        const bankAmount = round2(totals.netPay - cashAmount);
        let paymentMethod: 'bank_transfer' | 'cash' | 'cheque' | 'mobile_banking' =
          st?.paymentMethod ?? (bankAmount === 0 && cashAmount > 0 ? 'cash' : 'bank_transfer');

        if (sheetType === 'beftn') {
          if (bankAmount <= 0) continue;
          paymentMethod = 'bank_transfer';
        } else if (sheetType === 'cash') {
          if (hasExplicitCashSplits && !hasSplitOverride) continue;
          if (cashAmount <= 0) continue;
          paymentMethod = bankAmount > 0 ? 'bank_transfer' : 'cash';
        }

        if (dto.saveCashDefaults && hasSplitOverride) {
          await m.update(Employee, { id: emp.id }, { defaultCashAmount: cashAmount });
        }

        const projectName = emp.projectLocation || emp.department?.name || emp.workLocation || emp.business?.name || 'Head Office/Overhead';
        const snapshot: PayslipSnapshot = {
          employeeNo: emp.employeeNo,
          name: empDisplayName(emp),
          email: emp.workEmail,
          business: emp.business?.name ?? null,
          businessCode: emp.business?.code ?? null,
          department: emp.department?.name ?? null,
          projectName,
          designation: emp.designation?.name ?? null,
          grade: emp.grade?.code ?? null,
          employmentType: emp.employmentType,
          employeeStatus: emp.status,
          joiningDate: emp.joiningDate,
          confirmationDate: emp.confirmationDate,
          bankName: emp.bankName,
          bankBranch: emp.bankBranch,
          bankAccountName: emp.bankAccountName,
          bankAccountMasked: this.crypto.mask(this.safeDecrypt(emp.bankAccountNumberEncrypted)),
          routingBranchCode: emp.routingBranchCode,
        };

        const slip = await m.save(
          Payslip,
          m.create(Payslip, {
            payslipNo: `${slipPrefix}${String(seq++).padStart(3, '0')}`,
            payRunId: run.id,
            employeeId: emp.id,
            snapshot,
            month,
            workingDays,
            presentDays,
            weekendHolidayDays,
            leaveEnjoyDays,
            unpaidLeaveDays,
            absentDays,
            lateDays,
            overtimeHours,
            payableDays,
            conveyanceAmount: calc.conveyance,
            salary: calc.salary,
            splAllowance: calc.splAllowance,
            basicAmount: calc.basic,
            houseRentAmount: calc.houseRent,
            medicalAmount: calc.medical,
            arrearAmount: calc.arrear,
            othersAmount: calc.others,
            pfEnabled: calc.pfEnabled,
            pfEmployee: calc.pfEmployee,
            pfEmployerContribution: calc.pfEmployerContribution,
            loanAdvance: calc.loanAdvance,
            incomeTax: calc.incomeTax,
            administrativeDeduction: calc.administrative,
            cashAmount,
            bankAmount,
            mobileBill: 0,
            grossEarnings: totals.grossEarnings,
            totalDeductions: totals.totalDeductions,
            netPay: totals.netPay,
            paymentMethod,
            paymentDate: dto.paymentDate ?? null,
            payStatus: 'draft',
            isFinalSettlement,
            flags,
            notes: null,
          }),
        );

        await m.save(
          PayslipItem,
          lineItems.map((it) => m.create(PayslipItem, { ...it, payslipId: slip.id })),
        );

        createdCount += 1;
        totalGross = round2(totalGross + totals.grossEarnings);
        totalDeductions = round2(totalDeductions + totals.totalDeductions);
        totalNet = round2(totalNet + totals.netPay);
        totalCash = round2(totalCash + cashAmount);
        totalBank = round2(totalBank + bankAmount);
        totalPfContribution = round2(totalPfContribution + calc.pfEmployerContribution);
      }

      if (createdCount === 0) {
        if (sheetType === 'beftn') {
          throw new BadRequestException('No eligible employees have a positive BEFTN bank transfer amount for the selected filters');
        }
        if (sheetType === 'cash') {
          throw new BadRequestException('No employees were selected with a Cash Amount greater than 0. Select the employee(s) getting cash and enter their Cash amount.');
        }
        throw new BadRequestException('No eligible employees matched the selected filters');
      }

      await m.update(PayRun, { id: run.id }, {
        employeeCount: createdCount,
        totalGross,
        totalDeductions,
        totalNet,
        totalCash,
        totalBank,
        totalPfContribution,
      });
      return run.id;
    });

    await this.audit.log({
      action: 'payroll.run.create',
      actor,
      entity: 'pay_run',
      entityId: createdRunId,
      after: { runNo, month, sheetType, employeeCount: createdCount },
      meta,
    });

    return this.getPayRun(createdRunId, actor);
  }

  private async recalcPayRunTotals(runId: string) {
    const slips = await this.slipRepo.find({ where: { payRunId: runId } });
    const totalGross = round2(slips.reduce((s, x) => s + Number(x.grossEarnings), 0));
    const totalDeductions = round2(slips.reduce((s, x) => s + Number(x.totalDeductions), 0));
    const totalNet = round2(slips.reduce((s, x) => s + Number(x.netPay), 0));
    const totalCash = round2(slips.reduce((s, x) => s + Number(x.cashAmount), 0));
    const totalBank = round2(slips.reduce((s, x) => s + Number(x.bankAmount), 0));
    const totalPfContribution = round2(slips.reduce((s, x) => s + Number(x.pfEmployerContribution), 0));
    await this.runRepo.update(runId, { employeeCount: slips.length, totalGross, totalDeductions, totalNet, totalCash, totalBank, totalPfContribution });
  }

  /** Recalculates a single payslip using the real-world SPL formula engine and updates its line items & pay run totals. */
  async updatePayslipFormula(payslipId: string, dto: UpdatePayslipFormulaDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const slip = await this.slipRepo.findOne({ where: { id: payslipId }, relations: { payRun: true } });
    if (!slip) throw new NotFoundException('Payslip not found');
    if (slip.payRun.status !== 'draft' && slip.payRun.status !== 'under_review') {
      throw new BadRequestException('Payslips can only be edited while the pay run is Draft or Under Review');
    }

    const settings = await this.getSettings();
    const calc = calculateSplPayroll(
      {
        salary: dto.salary,
        payableDays: dto.payableDays ?? slip.payableDays,
        splAllowance: dto.splAllowance ?? slip.splAllowance,
        conveyance: dto.conveyance ?? slip.conveyanceAmount,
        arrear: dto.arrear ?? slip.arrearAmount,
        others: dto.others ?? slip.othersAmount,
        pfEnabled: dto.pfEnabled ?? slip.pfEnabled,
        loanAdvance: dto.loanAdvance ?? slip.loanAdvance,
        incomeTax: dto.incomeTax ?? slip.incomeTax,
        administrative: dto.administrative ?? slip.administrativeDeduction,
        cashAmount: dto.cashAmount ?? slip.cashAmount,
        mobileBill: dto.mobileBill ?? slip.mobileBill,
      },
      { ...settings, monthDivisor: slip.payRun.monthDivisor || settings.monthDivisor },
    );

    if (!calc.splitValid) {
      throw new BadRequestException('Cash + Bank must equal Salary Payable');
    }

    const comps = await this.compRepo.find();
    const compByCode = new Map(comps.map((c) => [c.code, c]));
    const items: Partial<PayslipItem>[] = [
      { componentId: compByCode.get('BASIC')?.id ?? null, code: 'BASIC', name: 'Basic Salary', category: 'earning', amount: calc.basic, isTaxable: true, source: 'manual', sortOrder: 10 },
      { componentId: compByCode.get('HRA')?.id ?? null, code: 'HRA', name: 'House Rent Allowance', category: 'earning', amount: calc.houseRent, isTaxable: true, source: 'manual', sortOrder: 20 },
      { componentId: compByCode.get('MED')?.id ?? null, code: 'MED', name: 'Medical Allowance', category: 'earning', amount: calc.medical, isTaxable: false, source: 'manual', sortOrder: 30 },
    ];
    if (calc.conveyance > 0) items.push({ componentId: compByCode.get('CONV')?.id ?? null, code: 'CONV', name: 'Conveyance', category: 'earning', amount: calc.conveyance, isTaxable: false, source: 'manual', sortOrder: 40 });
    if (calc.arrear > 0) items.push({ componentId: null, code: 'ARREAR', name: 'Arrear', category: 'earning', amount: calc.arrear, isTaxable: true, source: 'manual', sortOrder: 45 });
    if (calc.others > 0) items.push({ componentId: compByCode.get('OTHER_EARN')?.id ?? null, code: 'OTHERS', name: 'Others', category: 'earning', amount: calc.others, isTaxable: true, source: 'manual', sortOrder: 48 });
    if (calc.pfEmployee > 0) items.push({ componentId: compByCode.get('PF')?.id ?? null, code: 'PF', name: `Provident Fund (${settings.pfPercent}%)`, category: 'deduction', amount: calc.pfEmployee, isTaxable: false, source: 'manual', sortOrder: 120 });
    if (calc.loanAdvance > 0) items.push({ componentId: compByCode.get('LOAN')?.id ?? null, code: 'LOAN', name: 'Loan & Advance', category: 'deduction', amount: calc.loanAdvance, isTaxable: false, source: 'manual', sortOrder: 130 });
    if (calc.incomeTax > 0) items.push({ componentId: compByCode.get('TAX')?.id ?? null, code: 'TAX', name: 'Income Tax / AIT', category: 'deduction', amount: calc.incomeTax, isTaxable: false, source: 'manual', sortOrder: 110 });
    if (calc.administrative > 0) items.push({ componentId: compByCode.get('OTHER_DED')?.id ?? null, code: 'ADMIN', name: 'Administrative', category: 'deduction', amount: calc.administrative, isTaxable: false, source: 'manual', sortOrder: 155 });

    await this.ds.transaction(async (m) => {
      await m.delete(PayslipItem, { payslipId });
      await m.save(PayslipItem, items.map((it) => m.create(PayslipItem, { ...it, payslipId })));
      await m.update(Payslip, { id: payslipId }, {
        salary: calc.salary,
        splAllowance: calc.splAllowance,
        payableDays: calc.payableDays,
        basicAmount: calc.basic,
        houseRentAmount: calc.houseRent,
        medicalAmount: calc.medical,
        conveyanceAmount: calc.conveyance,
        arrearAmount: calc.arrear,
        othersAmount: calc.others,
        pfEnabled: calc.pfEnabled,
        pfEmployee: calc.pfEmployee,
        pfEmployerContribution: calc.pfEmployerContribution,
        loanAdvance: calc.loanAdvance,
        incomeTax: calc.incomeTax,
        administrativeDeduction: calc.administrative,
        grossEarnings: calc.grossSalary,
        totalDeductions: calc.totalDeduction,
        netPay: calc.salaryPayable,
        cashAmount: calc.cashAmount,
        bankAmount: calc.bankAmount,
        mobileBill: calc.mobileBill,
        ...(dto.notes !== undefined ? { notes: dto.notes ?? null } : {}),
      });
    });

    await this.recalcPayRunTotals(slip.payRunId);
    await this.audit.log({ action: 'payroll.payslip.formula', actor, entity: 'payslip', entityId: payslipId, after: { salary: calc.salary, netPay: calc.salaryPayable, cash: calc.cashAmount, bank: calc.bankAmount }, meta });
    return this.getPayslip(payslipId, actor);
  }

  private async loadExportPayload(runId: string, user: AuthUser): Promise<{ meta: ExportRunMeta; records: ExportSlipRecord[] }> {
    this.assertOrgAccess(user);
    const run = await this.runRepo.findOne({ where: { id: runId } });
    if (!run) throw new NotFoundException('Pay run not found');
    const settings = await this.getSettings();
    const slips = await this.slipRepo
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.employee', 'e', 'e.deletedAt IS NULL')
      .addSelect('e.bankAccountNumberEncrypted')
      .where('s.payRunId = :rid', { rid: runId })
      .orderBy('s.payslipNo', 'ASC')
      .getMany();

    const records: ExportSlipRecord[] = slips.map((s) => {
      const snap = (s.snapshot ?? {}) as Partial<PayslipSnapshot>;
      const net = Number(s.netPay || 0);
      const cash = Number(s.cashAmount || 0);
      const bank = s.bankAmount !== undefined && s.bankAmount !== null && Number(s.bankAmount) !== 0 ? Number(s.bankAmount) : round2(net - cash);
      return {
        payslipNo: s.payslipNo,
        employeeNo: snap.employeeNo ?? s.employee?.employeeNo ?? '—',
        name: snap.name ?? empDisplayName(s.employee),
        email: snap.email ?? s.employee?.workEmail ?? '',
        designation: snap.designation ?? '—',
        projectName: snap.projectName ?? s.employee?.projectLocation ?? snap.department ?? 'Head Office/Overhead',
        joiningDate: snap.joiningDate ?? s.employee?.joiningDate ?? '',
        confirmationDate: snap.confirmationDate ?? s.employee?.confirmationDate ?? null,
        bankAccountNo: this.safeDecrypt(s.employee?.bankAccountNumberEncrypted) ?? snap.bankAccountMasked ?? '',
        routingBranchCode: s.employee?.routingBranchCode ?? snap.routingBranchCode ?? '',
        presentDays: Number(s.presentDays || 0),
        weekendHolidayDays: Number(s.weekendHolidayDays || 0),
        leaveDays: Number(s.unpaidLeaveDays || 0),
        lateDays: Number(s.lateDays || 0),
        absentDays: Number(s.absentDays || 0),
        leaveEnjoyDays: Number(s.leaveEnjoyDays || 0),
        payableDays: Number(s.payableDays || 30),
        salary: Number(s.salary || s.grossEarnings || 0),
        splAllowance: Number(s.splAllowance || 0),
        basic: Number(s.basicAmount || 0),
        houseRent: Number(s.houseRentAmount || 0),
        medical: Number(s.medicalAmount || 0),
        conveyance: Number(s.conveyanceAmount || 0),
        arrear: Number(s.arrearAmount || 0),
        others: Number(s.othersAmount || 0),
        grossSalary: Number(s.grossEarnings || 0),
        pfEmployee: Number(s.pfEmployee || 0),
        loanAdvance: Number(s.loanAdvance || 0),
        incomeTax: Number(s.incomeTax || 0),
        administrative: Number(s.administrativeDeduction || 0),
        totalDeduction: Number(s.totalDeductions || 0),
        salaryPayable: net,
        pfEmployerContribution: Number(s.pfEmployerContribution || 0),
        cashAmount: cash,
        bankAmount: bank,
        mobileBill: Number(s.mobileBill || 0),
        remarks: s.notes ?? '',
      };
    });

    return {
      meta: {
        runNo: run.runNo,
        month: run.month,
        paymentDate: run.paymentDate,
        monthDivisor: run.monthDivisor || settings.monthDivisor || 30,
        basicPercent: Number(settings.basicPercent ?? 60),
        houseRentPercent: Number(settings.houseRentPercent ?? 30),
        medicalPercent: Number(settings.medicalPercent ?? 10),
        beftnTxCode: settings.beftnTxCode || '22',
      },
      records,
    };
  }

  async exportProjectWise(runId: string, format: 'xlsx' | 'pdf', letterhead: boolean, user: AuthUser, reqMeta: RequestMeta) {
    const { meta, records } = await this.loadExportPayload(runId, user);
    await this.audit.log({ action: `payroll.export.project_wise.${format}`, actor: user, entity: 'pay_run', entityId: runId, after: { count: records.length }, meta: reqMeta });
    if (format === 'pdf') {
      return { buf: buildProjectWiseSalaryPdf(meta, records, letterhead), type: PDF_MIME, filename: `Project-Wise-Salary-${meta.month}.pdf` };
    }
    return { buf: await buildProjectWiseSalaryWorkbook(meta, records), type: XLSX_MIME, filename: `Project-Wise-Salary-${meta.month}.xlsx` };
  }

  async exportBeftn(runId: string, format: 'xlsx' | 'csv', user: AuthUser, reqMeta: RequestMeta) {
    const { meta, records } = await this.loadExportPayload(runId, user);
    await this.audit.log({ action: `payroll.export.beftn.${format}`, actor: user, entity: 'pay_run', entityId: runId, after: { count: records.filter((r) => r.bankAmount > 0).length }, meta: reqMeta });
    if (format === 'csv') {
      return { buf: buildBeftnCsv(meta, records), type: CSV_MIME, filename: `BEFTN-Salary-${meta.month}.csv` };
    }
    return { buf: await buildBeftnWorkbook(meta, records), type: XLSX_MIME, filename: `BEFTN-Salary-${meta.month}.xlsx` };
  }

  async exportCashSheet(runId: string, format: 'xlsx' | 'pdf', letterhead: boolean, user: AuthUser, reqMeta: RequestMeta) {
    const { meta, records } = await this.loadExportPayload(runId, user);
    await this.audit.log({ action: `payroll.export.cash.${format}`, actor: user, entity: 'pay_run', entityId: runId, after: { count: records.filter((r) => r.cashAmount > 0).length }, meta: reqMeta });
    if (format === 'pdf') {
      return { buf: buildCashSalaryPdf(meta, records, letterhead), type: PDF_MIME, filename: `Cash-Salary-${meta.month}.pdf` };
    }
    return { buf: await buildCashSalaryWorkbook(meta, records), type: XLSX_MIME, filename: `Cash-Salary-${meta.month}.xlsx` };
  }

  async transitionPayRun(id: string, target: PayRunStatus, dto: TransitionPayRunDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const run = await this.runRepo.findOne({ where: { id } });
    if (!run) throw new NotFoundException('Pay run not found');
    if (!canTransitionPayRun(run.status, target)) {
      throw new BadRequestException(`Cannot change pay run from "${PAY_STATUS_LABELS[run.status]}" to "${PAY_STATUS_LABELS[target]}"`);
    }

    const now = new Date();
    const before = { status: run.status, paymentDate: run.paymentDate };
    run.status = target;
    if (dto.paymentDate) run.paymentDate = dto.paymentDate;
    if (dto.notes !== undefined) run.notes = dto.notes ?? run.notes;
    if (target === 'under_review') {
      run.reviewedBy = actor.id;
      run.reviewedAt = now;
    } else if (target === 'approved') {
      run.approvedBy = actor.id;
      run.approvedAt = now;
    } else if (target === 'paid') {
      run.paidBy = actor.id;
      run.paidAt = now;
      if (!run.paymentDate) run.paymentDate = today();
    } else if (target === 'locked') {
      run.lockedBy = actor.id;
      run.lockedAt = now;
    }

    await this.ds.transaction(async (m) => {
      await m.save(PayRun, run);
      await m.update(
        Payslip,
        { payRunId: id },
        { payStatus: target, ...(run.paymentDate ? { paymentDate: run.paymentDate } : {}) },
      );
    });

    await this.audit.log({
      action: `payroll.run.${target}`,
      actor,
      entity: 'pay_run',
      entityId: id,
      before,
      after: { status: target, paymentDate: run.paymentDate },
      meta,
    });

    if (target === 'paid') {
      const slips = await this.slipRepo.find({ where: { payRunId: id }, select: { employeeId: true } });
      void this.notifications.notifyEmployees(
        slips.map((s) => s.employeeId),
        {
          category: 'payroll',
          action: 'payroll.paid',
          title: `Payslip Ready — ${formatMonthTitle(run.month)}`,
          message: `Your salary for ${formatMonthTitle(run.month)} (${run.runNo}) has been marked Paid.`,
          link: '/payroll/payslips',
          actor: { id: actor.id, email: actor.email },
          entity: 'pay_run',
          entityId: id,
        },
      );
    }

    return this.getPayRun(id, actor);
  }

  async deletePayRun(id: string, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const run = await this.runRepo.findOne({ where: { id } });
    if (!run) throw new NotFoundException('Pay run not found');
    if (run.status === 'locked') {
      throw new BadRequestException('Locked pay runs cannot be deleted');
    }
    await this.runRepo.delete(id);
    await this.audit.log({ action: 'payroll.run.delete', actor, entity: 'pay_run', entityId: id, before: { runNo: run.runNo, month: run.month, status: run.status }, meta });
  }

  // ==================== Inline Adjustments & CSV Import ====================

  async updatePayslipAdjustments(payslipId: string, dto: UpdatePayslipAdjustmentsDto, actor: AuthUser, meta: RequestMeta) {
    this.assertOrgAccess(actor);
    const slip = await this.slipRepo.findOne({ where: { id: payslipId }, relations: { payRun: true, items: true } });
    if (!slip) throw new NotFoundException('Payslip not found');
    if (slip.payRun.status !== 'draft' && slip.payRun.status !== 'under_review') {
      throw new BadRequestException('Payslips can only be edited while the pay run is Draft or Under Review');
    }

    await this.ds.transaction(async (m) => {
      if (dto.items) {
        await m.delete(PayslipItem, { payslipId });
        const newItems = dto.items.map((it, idx) =>
          m.create(PayslipItem, {
            payslipId,
            componentId: it.componentId ?? null,
            code: it.code.toUpperCase(),
            name: it.name.trim(),
            category: it.category,
            amount: round2(it.amount),
            isTaxable: it.isTaxable ?? it.category === 'earning',
            isAdjustment: true,
            source: 'manual',
            note: it.note ?? null,
            sortOrder: it.category === 'earning' ? 90 + idx : 190 + idx,
          }),
        );
        await m.save(PayslipItem, newItems);
        const totals = recalcPayslipTotals(newItems);
        slip.grossEarnings = totals.grossEarnings;
        slip.totalDeductions = totals.totalDeductions;
        slip.netPay = totals.netPay;
      }
      if (dto.paymentMethod) slip.paymentMethod = dto.paymentMethod;
      if (dto.isFinalSettlement !== undefined) slip.isFinalSettlement = dto.isFinalSettlement;
      if (dto.notes !== undefined) slip.notes = dto.notes ?? null;
      await m.save(Payslip, slip);
    });

    await this.recalcPayRunTotals(slip.payRunId);
    await this.audit.log({
      action: 'payroll.payslip.adjust',
      actor,
      entity: 'payslip',
      entityId: payslipId,
      after: { payslipNo: slip.payslipNo, netPay: slip.netPay },
      meta,
    });
    return this.getPayslip(payslipId, actor);
  }

  async importAdjustments(
    payRunId: string,
    file: { buffer: Buffer; originalname: string },
    dryRun: boolean,
    actor: AuthUser,
    meta: RequestMeta,
  ) {
    this.assertOrgAccess(actor);
    const run = await this.runRepo.findOne({ where: { id: payRunId } });
    if (!run) throw new NotFoundException('Pay run not found');
    if (run.status !== 'draft' && run.status !== 'under_review') {
      throw new BadRequestException('Adjustments can only be imported into Draft or Under Review pay runs');
    }

    const slips = await this.slipRepo.find({ where: { payRunId }, relations: { items: true } });
    const slipByEmpNo = new Map(
      slips
        .map((s) => [(s.snapshot?.employeeNo ?? '').trim().toLowerCase(), s] as const)
        .filter(([k]) => k.length > 0),
    );
    const comps = await this.compRepo.find();
    const compByCode = new Map(comps.map((c) => [c.code.toUpperCase(), c]));

    const rawRows: string[][] = [];
    const ext = file.originalname.toLowerCase();
    if (ext.endsWith('.xlsx')) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.buffer as unknown as ExcelJS.Buffer);
      const ws = wb.worksheets[0];
      if (!ws) throw new BadRequestException('Excel workbook has no sheets');
      ws.eachRow((row) => {
        const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
        rawRows.push(vals.map((v) => String(v ?? '').trim()));
      });
    } else {
      const lines = file.buffer.toString('utf8').split(/\r?\n/).filter((l) => l.trim() !== '');
      for (const line of lines) {
        rawRows.push(line.split(',').map((c) => c.trim().replace(/^"|"$/g, '').replace(/""/g, '"')));
      }
    }

    if (rawRows.length < 2) throw new BadRequestException('File must contain a header row and at least one data row');
    const headers = rawRows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const idxOf = (names: string[]) => headers.findIndex((h) => names.includes(h));
    const iEmp = idxOf(['employeeno', 'employeeid', 'empno', 'empid', 'id']);
    const iCode = idxOf(['code', 'componentcode', 'component']);
    const iName = idxOf(['name', 'label', 'componentname']);
    const iCat = idxOf(['category', 'type']);
    const iAmt = idxOf(['amount', 'value']);
    const iNote = idxOf(['note', 'notes', 'remarks']);
    if (iEmp < 0 || iCode < 0 || iAmt < 0) {
      throw new BadRequestException('Required columns: employeeNo, code, amount (optional: name, category, note)');
    }

    const errors: { row: number; messages: string[] }[] = [];
    const parsed: { slip: Payslip; code: string; name: string; category: 'earning' | 'deduction'; amount: number; note: string | null }[] = [];

    for (let r = 1; r < rawRows.length; r++) {
      const row = rawRows[r];
      const msgs: string[] = [];
      const empNo = (row[iEmp] ?? '').trim();
      const slip = slipByEmpNo.get(empNo.toLowerCase());
      if (!slip) msgs.push(`Employee "${empNo}" is not in pay run ${run.runNo}`);

      const code = (row[iCode] ?? '').trim().toUpperCase();
      if (!code) msgs.push('Component code is required');
      const comp = compByCode.get(code);

      const rawCat = iCat >= 0 ? (row[iCat] ?? '').trim().toLowerCase() : '';
      const category = (rawCat === 'earning' || rawCat === 'deduction' ? rawCat : comp?.category) as 'earning' | 'deduction' | undefined;
      if (!category) msgs.push('Category must be "earning" or "deduction"');

      const amount = Number((row[iAmt] ?? '').replace(/,/g, ''));
      if (!Number.isFinite(amount) || amount < 0) msgs.push('Amount must be a non-negative number');

      const name = (iName >= 0 && row[iName]) || comp?.name || code;
      const note = iNote >= 0 ? row[iNote] || null : null;

      if (msgs.length) errors.push({ row: r + 1, messages: msgs });
      else if (slip && category) parsed.push({ slip, code, name, category, amount: round2(amount), note });
    }

    if (dryRun || errors.length > 0) {
      return { dryRun: true, total: rawRows.length - 1, valid: parsed.length, applied: 0, errors };
    }

    await this.ds.transaction(async (m) => {
      const touched = new Set<string>();
      for (const p of parsed) {
        touched.add(p.slip.id);
        await m.save(
          PayslipItem,
          m.create(PayslipItem, {
            payslipId: p.slip.id,
            componentId: compByCode.get(p.code)?.id ?? null,
            code: p.code,
            name: p.name,
            category: p.category,
            amount: p.amount,
            isTaxable: compByCode.get(p.code)?.isTaxable ?? p.category === 'earning',
            isAdjustment: true,
            source: 'import',
            note: p.note,
            sortOrder: p.category === 'earning' ? 95 : 195,
          }),
        );
      }
      for (const slipId of touched) {
        const items = await m.find(PayslipItem, { where: { payslipId: slipId } });
        const totals = recalcPayslipTotals(items);
        await m.update(Payslip, { id: slipId }, totals);
      }
    });

    await this.recalcPayRunTotals(payRunId);
    await this.audit.log({
      action: 'payroll.adjustments.import',
      actor,
      entity: 'pay_run',
      entityId: payRunId,
      after: { applied: parsed.length },
      meta,
    });
    return { dryRun: false, total: rawRows.length - 1, valid: parsed.length, applied: parsed.length, errors: [] };
  }

  // ==================== Payslips ====================

  private decoratePayslip(s: Payslip, revealSensitive = false) {
    const items = [...(s.items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
    const earnings = items.filter((i) => i.category === 'earning');
    const deductions = items.filter((i) => i.category === 'deduction');
    const snap = (s.snapshot ?? {}) as Partial<PayslipSnapshot>;
    const bankMasked = snap.bankAccountMasked ?? null;
    const net = round2(s.netPay || 0);
    const cash = round2(s.cashAmount || 0);
    return {
      id: s.id,
      payslipNo: s.payslipNo,
      payRunId: s.payRunId,
      payRunNo: s.payRun?.runNo ?? '',
      employeeId: s.employeeId,
      snapshot: {
        employeeNo: snap.employeeNo ?? s.employee?.employeeNo ?? '—',
        name: snap.name ?? empDisplayName(s.employee),
        email: snap.email ?? s.employee?.workEmail ?? null,
        business: snap.business ?? null,
        businessCode: snap.businessCode ?? null,
        department: snap.department ?? null,
        projectName: snap.projectName ?? snap.department ?? 'Head Office/Overhead',
        designation: snap.designation ?? null,
        grade: snap.grade ?? null,
        employmentType: snap.employmentType ?? 'permanent',
        employeeStatus: snap.employeeStatus ?? 'active',
        joiningDate: snap.joiningDate ?? s.employee?.joiningDate ?? '',
        confirmationDate: snap.confirmationDate ?? s.employee?.confirmationDate ?? null,
        bankName: snap.bankName ?? s.employee?.bankName ?? null,
        bankBranch: snap.bankBranch ?? s.employee?.bankBranch ?? null,
        bankAccountName: snap.bankAccountName ?? s.employee?.bankAccountName ?? null,
        routingBranchCode: snap.routingBranchCode ?? s.employee?.routingBranchCode ?? null,
        bankAccountMasked: revealSensitive && s.employee?.bankAccountNumberEncrypted
          ? this.formatBankDisplay(s.employee.bankAccountNumberEncrypted, true) ?? bankMasked
          : bankMasked,
      },
      month: s.month,
      monthLabel: formatMonthTitle(s.month),
      workingDays: s.workingDays ?? 22,
      presentDays: round2(s.presentDays),
      weekendHolidayDays: round2(s.weekendHolidayDays),
      leaveEnjoyDays: round2(s.leaveEnjoyDays),
      payableDays: round2(s.payableDays || 30),
      unpaidLeaveDays: round2(s.unpaidLeaveDays),
      absentDays: round2(s.absentDays),
      lateDays: s.lateDays ?? 0,
      overtimeHours: round2(s.overtimeHours),
      conveyanceAmount: round2(s.conveyanceAmount),
      salary: round2(s.salary || s.grossEarnings),
      splAllowance: round2(s.splAllowance),
      basicAmount: round2(s.basicAmount),
      houseRentAmount: round2(s.houseRentAmount),
      medicalAmount: round2(s.medicalAmount),
      arrearAmount: round2(s.arrearAmount),
      othersAmount: round2(s.othersAmount),
      pfEnabled: !!s.pfEnabled,
      pfEmployee: round2(s.pfEmployee),
      pfEmployerContribution: round2(s.pfEmployerContribution),
      loanAdvance: round2(s.loanAdvance),
      incomeTax: round2(s.incomeTax),
      administrativeDeduction: round2(s.administrativeDeduction),
      cashAmount: cash,
      bankAmount: s.bankAmount !== undefined && s.bankAmount !== null && Number(s.bankAmount) !== 0 ? round2(s.bankAmount) : round2(net - cash),
      mobileBill: round2(s.mobileBill),
      grossEarnings: round2(s.grossEarnings),
      totalDeductions: round2(s.totalDeductions),
      netPay: net,
      amountInWords: takaInWords(s.netPay),
      paymentMethod: s.paymentMethod,
      paymentMethodLabel: PAYMENT_METHOD_LABELS[s.paymentMethod] ?? s.paymentMethod,
      paymentDate: s.paymentDate,
      payStatus: s.payStatus,
      payStatusLabel: PAY_STATUS_LABELS[s.payStatus] ?? s.payStatus,
      isFinalSettlement: s.isFinalSettlement,
      flags: s.flags ?? [],
      notes: s.notes,
      earnings,
      deductions,
      items,
      createdAt: s.createdAt,
    };
  }

  async listPayslips(q: ListPayslipsDto, user: AuthUser) {
    const qb = this.slipRepo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.payRun', 'r')
      .innerJoinAndSelect('s.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('s.items', 'it');

    await this.scope.apply(qb as never, 'e', user);
    // Self-service employees only see approved/paid/locked payslips belonging to themselves.
    if (user.scope === DataScope.OWN) {
      qb.andWhere('s.payStatus IN (:...vis)', { vis: ['approved', 'paid', 'locked'] });
    }
    if (q.month) qb.andWhere('s.month = :m', { m: q.month });
    if (q.payRunId) qb.andWhere('s.payRunId = :rid', { rid: q.payRunId });
    if (q.businessId) qb.andWhere('e.businessId = :bid', { bid: q.businessId });
    if (q.departmentId) qb.andWhere('e.departmentId = :did', { did: q.departmentId });
    if (q.employmentType) qb.andWhere('e.employmentType = :et', { et: q.employmentType });
    if (q.employeeStatus) qb.andWhere('e.status = :es', { es: q.employeeStatus });
    if (q.payStatus) qb.andWhere('s.payStatus = :ps', { ps: q.payStatus });
    if (q.search) {
      const t = `%${escLike(q.search)}%`;
      qb.andWhere(
        `(s.payslipNo ILIKE :t OR s.snapshot->>'employeeNo' ILIKE :t OR s.snapshot->>'name' ILIKE :t OR s.snapshot->>'email' ILIKE :t)`,
        { t },
      );
    }

    const [rows, total] = await qb
      .orderBy('s.month', 'DESC')
      .addOrderBy('s.payslipNo', 'ASC')
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();

    const reveal = user.permissions.includes('employee:view-sensitive');
    return toPage(rows.map((r) => this.decoratePayslip(r, reveal)), total, q.page, q.limit);
  }

  async getPayslip(id: string, user: AuthUser) {
    const qb = this.slipRepo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.payRun', 'r')
      .innerJoinAndSelect('s.employee', 'e', 'e.deletedAt IS NULL')
      .addSelect('e.bankAccountNumberEncrypted')
      .leftJoinAndSelect('s.items', 'it')
      .where('s.id = :id', { id });
    await this.scope.apply(qb as never, 'e', user);
    const slip = await qb.getOne();
    if (!slip) throw new NotFoundException('Payslip not found');
    if (user.scope === DataScope.OWN && !['approved', 'paid', 'locked'].includes(slip.payStatus)) {
      throw new NotFoundException('Payslip not found');
    }
    return this.decoratePayslip(slip, user.permissions.includes('employee:view-sensitive'));
  }

  async exportPayslipPdf(id: string, q: LetterheadQueryDto, user: AuthUser, meta: RequestMeta) {
    const slip = await this.getPayslip(id, user);
    const letterhead = q.letterhead !== false;
    const buf = buildPayslipPdf({
      payslipNo: slip.payslipNo,
      payRunNo: slip.payRunNo,
      monthLabel: slip.monthLabel,
      payStatus: slip.payStatusLabel,
      paymentDate: slip.paymentDate,
      paymentMethod: slip.paymentMethodLabel,
      employeeNo: slip.snapshot.employeeNo,
      employeeName: slip.snapshot.name,
      email: slip.snapshot.email ?? '—',
      business: slip.snapshot.business ?? slip.snapshot.businessCode ?? 'Smart Properties Limited',
      department: slip.snapshot.department ?? '—',
      designation: slip.snapshot.designation ?? '—',
      grade: slip.snapshot.grade ?? '',
      employmentType: TITLE_LABEL[slip.snapshot.employmentType] ?? slip.snapshot.employmentType,
      employeeStatus: TITLE_LABEL[slip.snapshot.employeeStatus] ?? slip.snapshot.employeeStatus,
      joiningDate: slip.snapshot.joiningDate,
      bankName: slip.snapshot.bankName,
      bankBranch: slip.snapshot.bankBranch,
      bankAccountMasked: slip.snapshot.bankAccountMasked,
      workingDays: slip.workingDays,
      presentDays: slip.presentDays,
      unpaidLeaveDays: slip.unpaidLeaveDays,
      absentDays: slip.absentDays,
      lateDays: slip.lateDays,
      overtimeHours: slip.overtimeHours,
      conveyanceAmount: slip.conveyanceAmount,
      isFinalSettlement: slip.isFinalSettlement,
      earnings: slip.earnings.map((e) => ({ name: e.name, code: e.code, amount: e.amount, note: e.note })),
      deductions: slip.deductions.map((d) => ({ name: d.name, code: d.code, amount: d.amount, note: d.note })),
      grossEarnings: slip.grossEarnings,
      totalDeductions: slip.totalDeductions,
      netPay: slip.netPay,
      amountInWords: slip.amountInWords,
      notes: slip.notes,
      letterhead,
    });
    await this.audit.log({ action: 'payroll.payslip.pdf', actor: user, entity: 'payslip', entityId: id, after: { letterhead }, meta });
    return { buf, type: PDF_MIME, filename: `payslip-${slip.snapshot.employeeNo}-${slip.month}.pdf` };
  }

  async exportPayslipDocx(id: string, q: LetterheadQueryDto, user: AuthUser, meta: RequestMeta) {
    const slip = await this.getPayslip(id, user);
    const letterhead = q.letterhead !== false;
    const rows: (string | number)[][] = [];
    const maxLen = Math.max(slip.earnings.length, slip.deductions.length);
    for (let i = 0; i < maxLen; i++) {
      const e = slip.earnings[i];
      const d = slip.deductions[i];
      rows.push([e?.name ?? '', e ? round2(e.amount) : '', d?.name ?? '', d ? round2(d.amount) : '']);
    }
    const buf = buildLetterheadDocx({
      title: `SALARY PAYSLIP${slip.isFinalSettlement ? ' - FINAL SETTLEMENT' : ''}`,
      subtitle: `${slip.monthLabel}  |  Ref: ${slip.payslipNo}  |  Status: ${slip.payStatusLabel}`,
      metaPairs: [
        ['Employee ID', slip.snapshot.employeeNo],
        ['Employee Name', slip.snapshot.name],
        ['Business / Dept', `${slip.snapshot.business ?? 'SPL'} / ${slip.snapshot.department ?? '—'}`],
        ['Designation', slip.snapshot.designation ?? '—'],
        ['Payment Method', slip.paymentMethodLabel],
        ['Payment Date', slip.paymentDate ?? 'Pending'],
      ],
      headers: ['Earnings', 'Amount (BDT)', 'Deductions', 'Amount (BDT)'],
      rightAlignCols: [1, 3],
      rows,
      totalsRow: ['Gross Earnings', slip.grossEarnings, 'Total Deductions', slip.totalDeductions],
      footerNote: `Net Payable: BDT ${slip.netPay.toLocaleString('en-US', { minimumFractionDigits: 2 })}  (${slip.amountInWords})`,
      orientation: 'portrait',
      letterhead,
    });
    await this.audit.log({ action: 'payroll.payslip.docx', actor: user, entity: 'payslip', entityId: id, after: { letterhead }, meta });
    return { buf, type: DOCX_MIME, filename: `payslip-${slip.snapshot.employeeNo}-${slip.month}.docx` };
  }

  // ==================== Reports & Exports ====================

  private async loadReportPayslips(q: PayrollReportQueryDto, user: AuthUser) {
    this.assertOrgAccess(user);
    const qb = this.slipRepo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.payRun', 'r')
      .innerJoinAndSelect('s.employee', 'e', 'e.deletedAt IS NULL')
      .addSelect('e.bankAccountNumberEncrypted')
      .leftJoinAndSelect('s.items', 'it');
    await this.scope.apply(qb as never, 'e', user);
    if (q.payRunId) qb.andWhere('s.payRunId = :rid', { rid: q.payRunId });
    else if (q.month) qb.andWhere('s.month = :m', { m: q.month });
    if (q.businessId) qb.andWhere('e.businessId = :bid', { bid: q.businessId });
    if (q.departmentId) qb.andWhere('e.departmentId = :did', { did: q.departmentId });

    return qb.orderBy('s.month', 'DESC').addOrderBy('s.payslipNo', 'ASC').getMany();
  }

  async exportReport(q: PayrollReportQueryDto, user: AuthUser, meta: RequestMeta) {
    const slips = await this.loadReportPayslips(q, user);
    const letterhead = q.letterhead !== false;
    const periodLabel = q.month ? formatMonthTitle(q.month) : slips[0]?.month ? formatMonthTitle(slips[0].month) : 'All Periods';
    const fileTag = q.month ?? 'all';
    const revealBank = user.permissions.includes('employee:view-sensitive') || q.report === 'bank_advice';

    let title = 'Payroll Summary Report';
    let headers: string[] = [];
    let rows: (string | number)[][] = [];
    let moneyCols: number[] = [];
    let widths: number[] = [];
    let totalsRow: (string | number)[] = [];

    if (q.report === 'summary') {
      title = `Payroll Summary — ${periodLabel}`;
      headers = ['ID', 'Employee Name', 'Department', 'Designation', 'Gross (BDT)', 'Deductions (BDT)', 'Net Pay (BDT)', 'Status'];
      moneyCols = [4, 5, 6];
      widths = [14, 24, 18, 20, 16, 16, 16, 13];
      rows = slips.map((s) => {
        const sn = (s.snapshot ?? {}) as Partial<PayslipSnapshot>;
        return [
          sn.employeeNo ?? s.employee?.employeeNo ?? '—',
          sn.name ?? (`${s.employee?.firstName ?? ''} ${s.employee?.lastName ?? ''}`.trim() || '—'),
          sn.department ?? '—',
          sn.designation ?? '—',
          round2(s.grossEarnings),
          round2(s.totalDeductions),
          round2(s.netPay),
          PAY_STATUS_LABELS[s.payStatus] ?? s.payStatus,
        ];
      });
      totalsRow = [
        'TOTAL',
        `${slips.length} Employee(s)`,
        '',
        '',
        round2(slips.reduce((a, s) => a + s.grossEarnings, 0)),
        round2(slips.reduce((a, s) => a + s.totalDeductions, 0)),
        round2(slips.reduce((a, s) => a + s.netPay, 0)),
        '',
      ];
    } else if (q.report === 'bank_advice') {
      title = `Bank Disbursement Sheet — ${periodLabel}`;
      headers = ['ID', 'Employee Name', 'Bank Name', 'Branch', 'Account Name', 'Account No.', 'Method', 'Net Pay (BDT)'];
      moneyCols = [7];
      widths = [13, 22, 18, 15, 22, 20, 14, 16];
      rows = slips.map((s) => {
        const sn = (s.snapshot ?? {}) as Partial<PayslipSnapshot>;
        const empName = sn.name ?? (`${s.employee?.firstName ?? ''} ${s.employee?.lastName ?? ''}`.trim() || '—');
        return [
          sn.employeeNo ?? s.employee?.employeeNo ?? '—',
          empName,
          sn.bankName ?? '—',
          sn.bankBranch ?? '—',
          sn.bankAccountName ?? empName,
          this.formatBankDisplay(s.employee?.bankAccountNumberEncrypted, revealBank) ?? sn.bankAccountMasked ?? '—',
          PAYMENT_METHOD_LABELS[s.paymentMethod] ?? s.paymentMethod,
          round2(s.netPay),
        ];
      });
      totalsRow = ['TOTAL', `${slips.length} Transfers`, '', '', '', '', '', round2(slips.reduce((a, s) => a + s.netPay, 0))];
    } else if (q.report === 'tax_ait') {
      title = `Income Tax / AIT Deduction Report — ${periodLabel}`;
      headers = ['ID', 'Employee Name', 'Department', 'TIN', 'Gross Earnings (BDT)', 'Tax / AIT (BDT)'];
      moneyCols = [4, 5];
      widths = [14, 26, 20, 18, 20, 18];
      rows = slips.map((s) => {
        const sn = (s.snapshot ?? {}) as Partial<PayslipSnapshot>;
        const tax = (s.items ?? []).filter((i) => i.code === 'TAX').reduce((a, i) => a + Number(i.amount), 0);
        return [
          sn.employeeNo ?? s.employee?.employeeNo ?? '—',
          sn.name ?? (`${s.employee?.firstName ?? ''} ${s.employee?.lastName ?? ''}`.trim() || '—'),
          sn.department ?? '—',
          s.employee?.tin ?? '—',
          round2(s.grossEarnings),
          round2(tax),
        ];
      });
      totalsRow = [
        'TOTAL',
        `${slips.length} Employee(s)`,
        '',
        '',
        round2(rows.reduce((a, r) => a + Number(r[4]), 0)),
        round2(rows.reduce((a, r) => a + Number(r[5]), 0)),
      ];
    } else if (q.report === 'pf_report') {
      title = `Provident Fund (PF) Report — ${periodLabel}`;
      headers = ['ID', 'Employee Name', 'Department', 'Basic (BDT)', 'Employee PF (BDT)', 'Employer Match (BDT)', 'Total PF (BDT)'];
      moneyCols = [3, 4, 5, 6];
      widths = [14, 24, 18, 16, 17, 17, 16];
      rows = slips.map((s) => {
        const sn = (s.snapshot ?? {}) as Partial<PayslipSnapshot>;
        const basic = (s.items ?? []).filter((i) => i.code === 'BASIC').reduce((a, i) => a + Number(i.amount), 0);
        const pf = (s.items ?? []).filter((i) => i.code === 'PF').reduce((a, i) => a + Number(i.amount), 0);
        return [
          sn.employeeNo ?? s.employee?.employeeNo ?? '—',
          sn.name ?? (`${s.employee?.firstName ?? ''} ${s.employee?.lastName ?? ''}`.trim() || '—'),
          sn.department ?? '—',
          round2(basic),
          round2(pf),
          round2(pf),
          round2(pf * 2),
        ];
      });
      totalsRow = [
        'TOTAL',
        `${slips.length} Employee(s)`,
        '',
        round2(rows.reduce((a, r) => a + Number(r[3]), 0)),
        round2(rows.reduce((a, r) => a + Number(r[4]), 0)),
        round2(rows.reduce((a, r) => a + Number(r[5]), 0)),
        round2(rows.reduce((a, r) => a + Number(r[6]), 0)),
      ];
    } else {
      title = `Department-wise Payroll Cost — ${periodLabel}`;
      headers = ['Department', 'Employees', 'Total Gross (BDT)', 'Total Deductions (BDT)', 'Total Net Pay (BDT)'];
      moneyCols = [2, 3, 4];
      widths = [26, 14, 20, 20, 20];
      const byDept = new Map<string, { count: number; gross: number; ded: number; net: number }>();
      for (const s of slips) {
        const key = s.snapshot?.department ?? 'Unassigned';
        const cur = byDept.get(key) ?? { count: 0, gross: 0, ded: 0, net: 0 };
        cur.count += 1;
        cur.gross = round2(cur.gross + s.grossEarnings);
        cur.ded = round2(cur.ded + s.totalDeductions);
        cur.net = round2(cur.net + s.netPay);
        byDept.set(key, cur);
      }
      rows = [...byDept.entries()].map(([dept, v]) => [dept, v.count, v.gross, v.ded, v.net]);
      totalsRow = [
        'TOTAL',
        slips.length,
        round2(rows.reduce((a, r) => a + Number(r[2]), 0)),
        round2(rows.reduce((a, r) => a + Number(r[3]), 0)),
        round2(rows.reduce((a, r) => a + Number(r[4]), 0)),
      ];
    }

    await this.audit.log({
      action: `payroll.report.${q.report}.${q.format}`,
      actor: user,
      entity: 'payroll_report',
      after: { report: q.report, format: q.format, count: slips.length, letterhead },
      meta,
    });

    if (q.format === 'csv') {
      return {
        buf: buildCsv(headers, [...rows, totalsRow]),
        type: CSV_MIME,
        filename: `payroll-${q.report}-${fileTag}.csv`,
      };
    }
    if (q.format === 'xlsx' || q.format === 'xlsx_raw') {
      const buf = await buildPayrollWorkbook({
        sheetName: q.report.toUpperCase(),
        title,
        subtitle: `Period: ${periodLabel}  |  Generated: ${today()}`,
        headers,
        rows,
        widths,
        moneyCols,
        totalsRow,
        styled: q.format === 'xlsx',
      });
      return { buf, type: XLSX_MIME, filename: `payroll-${q.report}-${fileTag}.xlsx` };
    }
    if (q.format === 'docx') {
      const buf = buildLetterheadDocx({
        title,
        subtitle: `Period: ${periodLabel}  |  Records: ${slips.length}`,
        headers,
        rows,
        rightAlignCols: moneyCols,
        totalsRow,
        orientation: 'landscape',
        letterhead,
      });
      return { buf, type: DOCX_MIME, filename: `payroll-${q.report}-${fileTag}.docx` };
    }

    const buf = buildLetterheadPdf({
      title,
      subtitle: `Period: ${periodLabel}  |  Records: ${slips.length}  |  Smart Properties Limited`,
      headers,
      widths,
      rightAlignCols: moneyCols,
      subtotalCols: moneyCols,
      rows,
      orientation: 'landscape',
      letterhead,
      signatures: [
        { label: 'Prepared By', sub: 'HR & Payroll' },
        { label: 'Checked By', sub: 'Accounts & Finance' },
        { label: 'Approved By', sub: 'Authorized Signatory' },
      ],
    });
    return { buf, type: PDF_MIME, filename: `payroll-${q.report}-${fileTag}.pdf` };
  }
}
