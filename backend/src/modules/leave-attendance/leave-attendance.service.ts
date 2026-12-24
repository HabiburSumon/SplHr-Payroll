import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { Between, DataSource, EntityManager, In, IsNull, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { Page, toPage } from '../../common/dto/pagination.dto';
import { DataScope, EmployeeStatus, UserStatus } from '../../common/enums';
import {
  AccrualMethod,
  ApprovalStatus,
  AttendanceSource,
  AttendanceStatus,
  CorrectionKind,
  HolidayType,
  LeaveStatus,
  LeaveType,
  Light,
  addDays,
  localDateTime,
  monthRange,
  pct,
  round,
  today,
} from '../../common/hr';
import { buildPdfReport } from '../../common/pdf';
import { AuthUser, RequestMeta } from '../../common/types';
import { XLSX_TYPE, buildWorkbook } from '../../common/xlsx';
import { AuditService } from '../audit/audit.service';
import { EmployeeScopeService } from '../employees/employee-scope.service';
import { Employee } from '../employees/employee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../users/user.entity';
import {
  ApproveRejectLeaveDto,
  AttendanceSummaryDto,
  BiometricImportDto,
  BulkAssignShiftDto,
  BulkAttendanceDto,
  BulkLeaveBalanceDto,
  CreateAttendanceRecordDto,
  CreateCorrectionDto,
  CreateDelegationDto,
  CreateLeaveRequestDto,
  CreateOvertimeRequestDto,
  CreateShiftSwapDto,
  ListAttendanceRecordsDto,
  ListLeaveRequestsDto,
  ProvisionYearBalancesDto,
  ReportFilterDto,
  ReviewDecisionDto,
  SaveHolidayDto,
  SaveLeaveTypeConfigDto,
  SaveOvertimeRuleDto,
  SaveShiftDto,
  UpdateAttendanceRecordDto,
  UpdateHolidayDto,
  UpdateLeaveBalanceDto,
  UpdateLeaveRequestDto,
  UpdateLeaveTypeConfigDto,
  UpdateOvertimeRuleDto,
  UpdateShiftDto,
  WebCheckDto,
} from './leave-attendance.dto';
import {
  ApprovalDelegation,
  AttendanceCorrection,
  AttendanceRecord,
  Holiday,
  LeaveBalance,
  LeaveRequest,
  LeaveTypeConfig,
  OvertimeRequest,
  OvertimeRule,
  Shift,
  ShiftAssignment,
  ShiftSwapRequest,
} from './leave-attendance.entity';
import { ShiftTiming, countLeaveWorkingDays, dayTypeForDate, evaluateShiftAttendance, round2 } from './leave-attendance.util';

const LEAVE_LABELS: Record<string, string> = {
  annual: 'Annual Leave',
  casual: 'Casual Leave',
  sick: 'Sick Leave',
  maternity: 'Maternity Leave',
  paternity: 'Paternity Leave',
  marriage: 'Marriage Leave',
  bereavement: 'Bereavement Leave',
  compensatory: 'Compensatory Off',
  unpaid: 'Leave Without Pay',
  study: 'Study Leave',
  other: 'Other Leave',
};

const ATTACHMENT_FILE_RE = /^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function detectAttachment(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF') return { ext: 'pdf', mime: 'application/pdf' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

const DEFAULT_SHIFT: ShiftTiming = {
  startTime: '09:00',
  endTime: '18:00',
  graceMinutes: 15,
  breakMinutes: 60,
  isNightShift: false,
  weeklyOffDays: [5, 6],
};

function toNum(v: string | number | null | undefined): number {
  return v === null || v === undefined ? 0 : Number(v);
}

function empName(e?: { firstName: string; lastName?: string | null } | null): string {
  return e ? `${e.firstName} ${e.lastName ?? ''}`.trim() : '—';
}

/** Format day counts with unit label (e.g., "4 Days", "1 Day"). */
function formatDays(days: number): string {
  const d = Math.round(days);
  return d === 1 ? '1 Day' : `${d} Days`;
}

/** Format work hours dynamically (< 60 min → minutes, ≥ 1 h → decimal hours). */
function formatWorkHours(hours: number): string {
  const minutes = Math.round(hours * 60);
  if (minutes < 60) {
    return minutes === 0 ? '0 m' : `${minutes} m`;
  }
  const h = round(hours, 2);
  return `${h} h`;
}

/** Format late/early minutes as hour-and-minute (e.g., "0 m", "45 m", "1 h 15 m", "2 h"). */
function formatLateEarly(minutes: number): string {
  const m = Math.round(minutes);
  if (m === 0) return '0 m';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${m} m`;
  if (rem === 0) return `${h} h`;
  return `${h} h ${rem} m`;
}

function toPlain(obj: unknown): Record<string, unknown> | null {
  if (!obj || typeof obj !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (v instanceof Date) out[k] = v.toISOString();
    else if (v && typeof v === 'object') continue;
    else out[k] = v;
  }
  return out;
}

@Injectable()
export class LeaveAttendanceService {
  private readonly attachmentsDir = resolve(process.env.UPLOAD_DIR || join(process.cwd(), 'uploads'), 'leave-attachments');
  private resolvedAttachDir: string | null = null;

  constructor(
    @InjectRepository(LeaveRequest) private readonly leaveRepo: Repository<LeaveRequest>,
    @InjectRepository(LeaveBalance) private readonly balanceRepo: Repository<LeaveBalance>,
    @InjectRepository(AttendanceRecord) private readonly attendanceRepo: Repository<AttendanceRecord>,
    @InjectRepository(Shift) private readonly shiftRepo: Repository<Shift>,
    @InjectRepository(ShiftAssignment) private readonly shiftAssignRepo: Repository<ShiftAssignment>,
    @InjectRepository(ShiftSwapRequest) private readonly swapRepo: Repository<ShiftSwapRequest>,
    @InjectRepository(Holiday) private readonly holidayRepo: Repository<Holiday>,
    @InjectRepository(LeaveTypeConfig) private readonly leaveConfigRepo: Repository<LeaveTypeConfig>,
    @InjectRepository(OvertimeRule) private readonly otRuleRepo: Repository<OvertimeRule>,
    @InjectRepository(OvertimeRequest) private readonly otReqRepo: Repository<OvertimeRequest>,
    @InjectRepository(AttendanceCorrection) private readonly corrRepo: Repository<AttendanceCorrection>,
    @InjectRepository(ApprovalDelegation) private readonly delegationRepo: Repository<ApprovalDelegation>,
    @InjectRepository(Employee) private readonly employeeRepo: Repository<Employee>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly scope: EmployeeScopeService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ==================== Helpers ====================

  private async getAttachDir(): Promise<string> {
    if (this.resolvedAttachDir) return this.resolvedAttachDir;
    try {
      await fs.mkdir(this.attachmentsDir, { recursive: true });
      this.resolvedAttachDir = this.attachmentsDir;
      return this.attachmentsDir;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
        const fallback = join(tmpdir(), 'hr-payroll-uploads', 'leave-attachments');
        await fs.mkdir(fallback, { recursive: true });
        this.resolvedAttachDir = fallback;
        return fallback;
      }
      throw err;
    }
  }

  private async loadScopedEmployee(employeeId: string, user: AuthUser): Promise<Employee> {
    const qb = this.employeeRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('e.id = :id', { id: employeeId });
    await this.scope.apply(qb, 'e', user);
    const emp = await qb.getOne();
    if (!emp) throw new NotFoundException('Employee not found or not accessible');
    return emp;
  }

  private shiftToTiming(shift?: Shift | null): ShiftTiming {
    return shift
      ? {
          startTime: shift.startTime,
          endTime: shift.endTime,
          graceMinutes: shift.graceMinutes,
          breakMinutes: shift.breakMinutes,
          isNightShift: shift.isNightShift,
          weeklyOffDays: shift.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
        }
      : DEFAULT_SHIFT;
  }

  private async getEffectiveShift(employeeId: string, date: string): Promise<Shift | null> {
    const assign = await this.shiftAssignRepo
      .createQueryBuilder('sa')
      .leftJoinAndSelect('sa.shift', 's')
      .where('sa.employeeId = :employeeId', { employeeId })
      .andWhere('sa.effectiveFrom <= :date', { date })
      .andWhere('(sa.effectiveTo IS NULL OR sa.effectiveTo >= :date)', { date })
      .orderBy('sa.effectiveFrom', 'DESC')
      .addOrderBy('sa.createdAt', 'DESC')
      .getOne();
    if (assign?.shift) return assign.shift;
    return this.shiftRepo.findOne({ where: { isActive: true }, order: { createdAt: 'ASC' } });
  }

  /**
   * Re-evaluates existing attendance records against current shift rules (start/end time,
   * grace/break minutes, night-shift flag, weekly off days), holidays, and overtime policies.
   */
  async recalculateAttendanceRecords(opts: {
    shiftId?: string;
    employeeIds?: string[];
    fromDate?: string;
    toDate?: string;
    dates?: string[];
  } = {}): Promise<{ total: number; recalculated: number }> {
    const qb = this.attendanceRepo
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.employee', 'e');

    if (opts.employeeIds?.length) qb.andWhere('a.employeeId IN (:...empIds)', { empIds: opts.employeeIds });
    if (opts.fromDate) qb.andWhere('a.date >= :fromDate', { fromDate: opts.fromDate });
    if (opts.toDate) qb.andWhere('a.date <= :toDate', { toDate: opts.toDate });
    if (opts.dates?.length) qb.andWhere('a.date IN (:...dates)', { dates: opts.dates });

    const records = await qb.getMany();
    if (!records.length) return { total: 0, recalculated: 0 };

    const minDate = records.reduce((m, r) => (r.date < m ? r.date : m), records[0].date);
    const maxDate = records.reduce((m, r) => (r.date > m ? r.date : m), records[0].date);
    const empIds = [...new Set(records.map((r) => r.employeeId))];

    const [shifts, assignments, holidays, otRules] = await Promise.all([
      this.shiftRepo.find({ order: { createdAt: 'ASC' } }),
      this.shiftAssignRepo
        .createQueryBuilder('sa')
        .where('sa.employeeId IN (:...empIds)', { empIds })
        .andWhere('sa.effectiveFrom <= :maxDate', { maxDate })
        .andWhere('(sa.effectiveTo IS NULL OR sa.effectiveTo >= :minDate)', { minDate })
        .orderBy('sa.effectiveFrom', 'DESC')
        .addOrderBy('sa.createdAt', 'DESC')
        .getMany(),
      this.holidayRepo.find({ where: { date: Between(minDate, maxDate), isWorkingHoliday: false } }),
      this.otRuleRepo.find({ where: { isActive: true }, order: { createdAt: 'ASC' } }),
    ]);

    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    const defaultShift = shifts.find((s) => s.isActive) ?? shifts[0] ?? null;
    const assignByEmp = new Map<string, ShiftAssignment[]>();
    for (const a of assignments) {
      assignByEmp.set(a.employeeId, [...(assignByEmp.get(a.employeeId) ?? []), a]);
    }

    const toSave: AttendanceRecord[] = [];
    for (const rec of records) {
      // Preserve approved leave records intact
      if (rec.status === AttendanceStatus.ON_LEAVE && rec.leaveRequestId) continue;

      const empAssigns = assignByEmp.get(rec.employeeId) ?? [];
      const matchedAssign = empAssigns.find(
        (a) => a.effectiveFrom <= rec.date && (!a.effectiveTo || a.effectiveTo >= rec.date),
      );
      const effectiveShift = (matchedAssign ? shiftById.get(matchedAssign.shiftId) : undefined) ?? defaultShift;

      // If scoped to a specific shift edit, only touch records governed by that shift (or previously linked to it)
      if (opts.shiftId && effectiveShift?.id !== opts.shiftId && rec.shiftId !== opts.shiftId) {
        continue;
      }

      const loc = rec.employee?.workLocation?.toLowerCase() ?? null;
      const holidayDates = new Set<string>();
      for (const h of holidays) {
        if (h.date === rec.date && (!h.location || !loc || h.location.toLowerCase() === loc)) {
          holidayDates.add(h.date);
        }
      }

      const shiftTiming = this.shiftToTiming(effectiveShift);
      const dayType = dayTypeForDate(rec.date, shiftTiming.weeklyOffDays, holidayDates);
      const empType = rec.employee?.employmentType;
      const otRule =
        otRules.find((r) => empType && r.employmentType === empType) ??
        otRules.find((r) => !r.employmentType) ??
        null;

      const nextShiftId = effectiveShift?.id ?? null;
      let nextStatus = rec.status;
      let nextWorkHours = toNum(rec.workHours);
      let nextOtHours = toNum(rec.overtimeHours);
      let nextLate = rec.lateMinutes;
      let nextEarly = rec.earlyLeaveMinutes;

      if (rec.checkIn || rec.checkOut) {
        const evalRes = evaluateShiftAttendance({
          checkIn: rec.checkIn,
          checkOut: rec.checkOut,
          shift: shiftTiming,
          dayType,
          otPolicy: otRule,
        });
        nextWorkHours = evalRes.workHours;
        nextOtHours = evalRes.overtimeHours;
        if (rec.isExempt) {
          nextLate = 0;
          nextEarly = 0;
        } else {
          nextStatus = evalRes.status;
          nextLate = evalRes.lateMinutes;
          nextEarly = evalRes.earlyLeaveMinutes;
        }
      } else if (!rec.isExempt && rec.status !== AttendanceStatus.ON_LEAVE) {
        if (dayType === 'holiday') nextStatus = AttendanceStatus.HOLIDAY;
        else if (dayType === 'weekend') nextStatus = AttendanceStatus.WEEKEND;
        else if (rec.status === AttendanceStatus.HOLIDAY || rec.status === AttendanceStatus.WEEKEND) {
          nextStatus = AttendanceStatus.ABSENT;
        }
      }

      const changed =
        rec.shiftId !== nextShiftId ||
        rec.status !== nextStatus ||
        toNum(rec.workHours) !== nextWorkHours ||
        toNum(rec.overtimeHours) !== nextOtHours ||
        rec.lateMinutes !== nextLate ||
        rec.earlyLeaveMinutes !== nextEarly;

      if (changed) {
        rec.shiftId = nextShiftId;
        rec.status = nextStatus;
        rec.workHours = nextWorkHours;
        rec.overtimeHours = nextOtHours;
        rec.lateMinutes = nextLate;
        rec.earlyLeaveMinutes = nextEarly;
        toSave.push(rec);
      }
    }

    if (toSave.length) {
      await this.attendanceRepo.save(toSave);
    }
    return { total: records.length, recalculated: toSave.length };
  }

  async recalculateAllAttendance(actor: AuthUser, meta: RequestMeta) {
    const res = await this.recalculateAttendanceRecords();
    await this.audit.log({
      action: 'attendance.recalculate',
      actor,
      entity: 'attendance_record',
      after: res,
      meta,
    });
    return res;
  }

  private async getHolidaySet(fromDate: string, toDate: string, location?: string | null): Promise<Set<string>> {
    const rows = await this.holidayRepo.find({
      where: { date: Between(fromDate, toDate), isWorkingHoliday: false },
    });
    const set = new Set<string>();
    for (const h of rows) {
      if (!h.location || !location || h.location.toLowerCase() === location.toLowerCase()) {
        set.add(h.date);
      }
    }
    return set;
  }

  private async getOtRuleForEmployee(emp: Employee): Promise<OvertimeRule | null> {
    const rules = await this.otRuleRepo.find({ where: { isActive: true }, order: { createdAt: 'ASC' } });
    return rules.find((r) => r.employmentType === emp.employmentType) ?? rules.find((r) => !r.employmentType) ?? null;
  }

  private async resolveLeaveConfig(emp: Employee, type: LeaveType): Promise<LeaveTypeConfig | null> {
    const configs = await this.leaveConfigRepo.find({ where: { type, isActive: true } });
    return (
      configs.find((c) => c.departmentId === emp.departmentId && c.employmentType === emp.employmentType) ??
      configs.find((c) => c.departmentId === emp.departmentId && !c.employmentType) ??
      configs.find((c) => !c.departmentId && c.employmentType === emp.employmentType) ??
      configs.find((c) => !c.departmentId && !c.employmentType) ??
      null
    );
  }

  private isAdminApprover(actor: AuthUser): boolean {
    return (
      actor.roles.some((r) => /^(super\s*admin|admin)$/i.test(r.trim())) ||
      actor.permissions.includes('role:write')
    );
  }

  private assertCanViewLeave(user: AuthUser) {
    if (
      !user.employeeId &&
      !user.permissions.includes('leave:read') &&
      !user.permissions.includes('leave:approve') &&
      !user.permissions.includes('leave:write') &&
      !this.isAdminApprover(user)
    ) {
      throw new ForbiddenException('You do not have permission to view leave requests');
    }
  }

  private canApproveLeave(actor: AuthUser): boolean {
    return actor.permissions.includes('leave:approve') || this.isAdminApprover(actor);
  }

  private async resolveUserLabels(userIds: (string | null | undefined)[]): Promise<Map<string, string>> {
    const ids = [...new Set(userIds.filter((x): x is string => !!x))];
    const map = new Map<string, string>();
    if (!ids.length) return map;
    const users = await this.userRepo.find({
      where: { id: In(ids) },
      relations: { roles: true },
    });
    const empIds = [...new Set(users.map((u) => u.employeeId).filter((x): x is string => !!x))];
    const empMap = new Map<string, string>();
    if (empIds.length) {
      const emps = await this.employeeRepo.find({
        where: { id: In(empIds) },
        select: { id: true, firstName: true, lastName: true },
      });
      for (const e of emps) empMap.set(e.id, `${e.firstName} ${e.lastName ?? ''}`.trim());
    }
    for (const u of users) {
      const person = (u.employeeId && empMap.get(u.employeeId)) || u.email;
      const roleName = u.roles?.[0]?.name;
      map.set(u.id, roleName ? `${person} (${roleName})` : person);
    }
    return map;
  }

  private async decorateLeaves(leaves: LeaveRequest[]) {
    if (!leaves.length) return [];
    const labels = await this.resolveUserLabels(
      leaves.flatMap((l) => [l.l1ApprovedBy, l.l2ApprovedBy, l.approvedBy, l.rejectedBy]),
    );
    return leaves.map((l) => {
      let approvalStageLabel = 'Pending';
      if (l.status === LeaveStatus.APPROVED) approvalStageLabel = 'Approved';
      else if (l.status === LeaveStatus.REJECTED) approvalStageLabel = 'Rejected';
      else if (l.status === LeaveStatus.CANCELLED) approvalStageLabel = 'Cancelled';
      else if (l.l1ApprovedBy && !l.l2ApprovedBy) approvalStageLabel = '1st Approved · Awaiting 2nd';
      else approvalStageLabel = 'Awaiting 1st Approval';

      return {
        ...l,
        requestedDays: l.requestedDays ?? l.days,
        employeeNo: l.employee?.employeeNo ?? '—',
        employeeName: empName(l.employee),
        department: l.employee?.department?.name ?? null,
        designation: l.employee?.designation?.name ?? null,
        typeLabel: LEAVE_LABELS[l.type] ?? l.type,
        l1ApprovedByName: l.l1ApprovedBy ? labels.get(l.l1ApprovedBy) ?? null : null,
        l2ApprovedByName: l.l2ApprovedBy ? labels.get(l.l2ApprovedBy) ?? null : null,
        approvedByName: l.approvedBy ? labels.get(l.approvedBy) ?? null : null,
        rejectedByName: l.rejectedBy ? labels.get(l.rejectedBy) ?? null : null,
        approvalStageLabel,
      };
    });
  }

  private decorateAttendance(a: AttendanceRecord) {
    return {
      ...a,
      employeeNo: a.employee?.employeeNo ?? '—',
      employeeName: empName(a.employee),
      department: a.employee?.department?.name ?? null,
      designation: a.employee?.designation?.name ?? null,
    };
  }

  private async getActiveDelegatesForUser(delegatorUserId: string, onDate: string): Promise<string[]> {
    const rows = await this.delegationRepo.find({
      where: {
        delegatorUserId,
        isActive: true,
        fromDate: LessThanOrEqual(onDate),
        toDate: MoreThanOrEqual(onDate),
      },
    });
    return rows.map((r) => r.delegateUserId);
  }

  private async isDelegateApprover(actorUserId: string, targetEmployee: Employee): Promise<boolean> {
    if (!targetEmployee.managerId) return false;
    const mgrUser = await this.userRepo.findOne({ where: { employeeId: targetEmployee.managerId }, select: { id: true } });
    if (!mgrUser) return false;
    const delegates = await this.getActiveDelegatesForUser(mgrUser.id, today());
    return delegates.includes(actorUserId);
  }

  private async checkRepeatedLateness(emp: Employee, date: string, actor: AuthUser) {
    const rule = await this.getOtRuleForEmployee(emp);
    const threshold = rule?.lateThresholdCount ?? 3;
    const { from, to } = monthRange(date.slice(0, 7));
    const lateCount = await this.attendanceRepo.count({
      where: {
        employeeId: emp.id,
        date: Between(from, to),
        status: AttendanceStatus.LATE,
        isExempt: false,
      },
    });
    if (lateCount >= threshold) {
      const msg = `${empName(emp)} (${emp.employeeNo}) has ${lateCount} late arrival(s) in ${date.slice(0, 7)} (threshold: ${threshold}).`;
      await this.notifications.notifyEmployees([emp.id], {
        category: 'attendance',
        action: 'attendance.repeated_late',
        title: 'Repeated lateness notice',
        message: `You have ${lateCount} late arrival(s) this month (policy threshold: ${threshold}).`,
        link: '/attendance',
        actor,
        includeActor: true,
        entity: 'employee',
        entityId: emp.id,
      });
      if (emp.managerId) {
        await this.notifications.notifyEmployees([emp.managerId], {
          category: 'attendance',
          action: 'attendance.repeated_late',
          title: 'Repeated lateness alert',
          message: msg,
          link: '/attendance',
          actor,
          entity: 'employee',
          entityId: emp.id,
        });
      }
    }
  }

  // ==================== Attachments (LVA-01) ====================

  async uploadAttachment(file: { buffer: Buffer; originalname: string }, actor: AuthUser) {
    if (file.buffer.length > 3 * 1024 * 1024) {
      throw new BadRequestException('Attachment must be 3 MB or smaller');
    }
    const detected = detectAttachment(file.buffer);
    if (!detected) {
      throw new BadRequestException('Upload a valid PDF, JPG, PNG, or WebP attachment (max 3 MB)');
    }
    const filename = `${randomUUID()}.${detected.ext}`;
    const dir = await this.getAttachDir();
    await fs.writeFile(join(dir, filename), file.buffer);
    return { attachmentUrl: `/api/leave-attendance/attachments/${filename}`, actorId: actor.id };
  }

  async readAttachment(file: string): Promise<{ buffer: Buffer; mime: string }> {
    if (!ATTACHMENT_FILE_RE.test(file)) throw new NotFoundException('Attachment not found');
    const ext = file.split('.').pop() ?? '';
    const mime = MIME_BY_EXT[ext];
    if (!mime) throw new NotFoundException('Attachment not found');
    try {
      const dir = await this.getAttachDir();
      const buffer = await fs.readFile(join(dir, file));
      return { buffer, mime };
    } catch {
      throw new NotFoundException('Attachment not found');
    }
  }

  // ==================== Leave Type Configuration (B.5) ====================

  async listLeaveTypeConfigs(user?: AuthUser) {
    if (user) this.assertCanViewLeave(user);
    return this.leaveConfigRepo.find({ order: { type: 'ASC', createdAt: 'ASC' } });
  }

  async createLeaveTypeConfig(dto: SaveLeaveTypeConfigDto, actor: AuthUser, meta: RequestMeta) {
    const saved = await this.leaveConfigRepo.save(this.leaveConfigRepo.create(dto as Partial<LeaveTypeConfig>));
    await this.syncCurrentYearBalancesForType(saved.type);
    await this.audit.log({ action: 'leave_type.create', actor, entity: 'leave_type_config', entityId: saved.id, after: toPlain(saved), meta });
    return saved;
  }

  async updateLeaveTypeConfig(id: string, dto: UpdateLeaveTypeConfigDto, actor: AuthUser, meta: RequestMeta) {
    const cur = await this.leaveConfigRepo.findOne({ where: { id } });
    if (!cur) throw new NotFoundException('Leave type configuration not found');
    const prevType = cur.type;
    const before = toPlain(cur);
    Object.assign(cur, Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)));
    const saved = await this.leaveConfigRepo.save(cur);
    await this.syncCurrentYearBalancesForType(saved.type);
    if (prevType !== saved.type) {
      await this.syncCurrentYearBalancesForType(prevType);
    }
    await this.audit.log({ action: 'leave_type.update', actor, entity: 'leave_type_config', entityId: id, before, after: toPlain(saved), meta });
    return saved;
  }

  private computeEntitledForPolicy(cfg: LeaveTypeConfig, year: number): number {
    const currentMonth = year === new Date().getFullYear() ? new Date().getMonth() + 1 : 12;
    return cfg.accrualMethod === AccrualMethod.MONTHLY
      ? round2((toNum(cfg.yearlyEntitlement) / 12) * currentMonth)
      : toNum(cfg.yearlyEntitlement);
  }

  private isEmployeeEligibleForPolicy(emp: Employee, cfg: LeaveTypeConfig | null): cfg is LeaveTypeConfig {
    if (!cfg || !cfg.isActive) return false;
    if (cfg.eligibleGender !== 'all' && emp.gender !== cfg.eligibleGender) return false;
    if (cfg.eligibleEmploymentTypes?.length && !cfg.eligibleEmploymentTypes.includes(emp.employmentType)) return false;
    return true;
  }

  private async syncEmployeeTypeBalance(
    emp: Employee,
    year: number,
    type: LeaveType,
    carryForwardFromPrevious: boolean,
  ): Promise<number> {
    const resolved = await this.resolveLeaveConfig(emp, type);
    const eligible = this.isEmployeeEligibleForPolicy(emp, resolved);
    const existing = await this.balanceRepo.findOneBy({ employeeId: emp.id, year, type });

    if (!eligible) {
      if (existing) {
        if (toNum(existing.taken) === 0 && toNum(existing.carriedForward) === 0) {
          await this.balanceRepo.delete(existing.id);
        } else {
          existing.entitled = 0;
          existing.balance = round2(toNum(existing.carriedForward) - toNum(existing.taken));
          await this.balanceRepo.save(existing);
        }
      }
      return 0;
    }

    const entitled = this.computeEntitledForPolicy(resolved, year);

    if (existing) {
      const prevEntitled = toNum(existing.entitled);
      if (prevEntitled !== entitled) {
        existing.entitled = entitled;
        existing.balance = round2(entitled + toNum(existing.carriedForward) - toNum(existing.taken));
        await this.balanceRepo.save(existing);
        return 1;
      }
      return 0;
    }

    let carriedForward = 0;
    if (carryForwardFromPrevious && toNum(resolved.carryForwardLimit) > 0) {
      const prev = await this.balanceRepo.findOneBy({ employeeId: emp.id, year: year - 1, type });
      if (prev && toNum(prev.balance) > 0) {
        carriedForward = Math.min(toNum(prev.balance), toNum(resolved.carryForwardLimit));
      }
    }

    if (entitled <= 0 && carriedForward <= 0) return 0;

    await this.balanceRepo.save(
      this.balanceRepo.create({
        employeeId: emp.id,
        year,
        type,
        entitled,
        carriedForward,
        taken: 0,
        balance: round2(entitled + carriedForward),
      }),
    );
    return 1;
  }

  private async syncCurrentYearBalancesForType(type: LeaveType): Promise<number> {
    const year = new Date().getFullYear();
    const employees = await this.employeeRepo.find({
      where: { status: In([EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE]), deletedAt: IsNull() },
    });
    let updated = 0;
    for (const emp of employees) {
      updated += await this.syncEmployeeTypeBalance(emp, year, type, true);
    }
    return updated;
  }

  private async ensureEmployeeYearBalances(emp: Employee, year: number, carryForwardFromPrevious: boolean): Promise<number> {
    if (![EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE].includes(emp.status)) return 0;
    const configs = await this.leaveConfigRepo.find({ where: { isActive: true }, order: { createdAt: 'ASC' } });
    const types = [...new Set(configs.map((c) => c.type))];
    let count = 0;
    for (const type of types) {
      count += await this.syncEmployeeTypeBalance(emp, year, type, carryForwardFromPrevious);
    }
    return count;
  }

  async provisionYearBalances(dto: ProvisionYearBalancesDto, actor: AuthUser, meta: RequestMeta) {
    const employees = await this.employeeRepo.find({
      where: { status: In([EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE]), deletedAt: IsNull() },
    });
    let created = 0;
    for (const emp of employees) {
      created += await this.ensureEmployeeYearBalances(emp, dto.year, !!dto.carryForwardFromPrevious);
    }

    await this.audit.log({ action: 'leave_balance.provision', actor, entity: 'leave_balance', after: { year: dto.year, created }, meta });
    return { year: dto.year, created };
  }

  // ==================== Leave Requests & Approval (B.6) ====================

  async createLeaveRequest(actor: AuthUser, dto: CreateLeaveRequestDto, meta: RequestMeta = {}) {
    const emp = await this.loadScopedEmployee(dto.employeeId, actor);
    if (dto.fromDate > dto.toDate) throw new BadRequestException('From date cannot be after To date');
    if (dto.isHalfDay && dto.fromDate !== dto.toDate) {
      throw new BadRequestException('Half-day leave must start and end on the same date');
    }

    const cfg = await this.resolveLeaveConfig(emp, dto.type);
    if (cfg) {
      if (cfg.eligibleGender !== 'all' && emp.gender && emp.gender !== cfg.eligibleGender) {
        throw new BadRequestException(`${cfg.name} is only eligible for ${cfg.eligibleGender} employees`);
      }
      if (cfg.eligibleEmploymentTypes?.length && !cfg.eligibleEmploymentTypes.includes(emp.employmentType)) {
        throw new BadRequestException(`${cfg.name} is not available for ${emp.employmentType} employees`);
      }
      if (cfg.minServiceMonths > 0) {
        const join = new Date(`${emp.joiningDate}T00:00:00Z`);
        const reqDate = new Date(`${dto.fromDate}T00:00:00Z`);
        const months = (reqDate.getUTCFullYear() - join.getUTCFullYear()) * 12 + (reqDate.getUTCMonth() - join.getUTCMonth());
        if (months < cfg.minServiceMonths) {
          throw new BadRequestException(`${cfg.name} requires at least ${cfg.minServiceMonths} months of service`);
        }
      }
      if (cfg.requiresAttachment && !dto.attachmentUrl) {
        throw new BadRequestException(`${cfg.name} requires a supporting attachment (e.g., medical certificate)`);
      }
    }

    // Overlap check (LVA-04)
    const overlap = await this.leaveRepo
      .createQueryBuilder('l')
      .where('l.employeeId = :empId', { empId: emp.id })
      .andWhere('l.status IN (:...sts)', { sts: [LeaveStatus.PENDING, LeaveStatus.APPROVED] })
      .andWhere('l.fromDate <= :to AND l.toDate >= :from', { from: dto.fromDate, to: dto.toDate })
      .getOne();
    if (overlap) {
      throw new ConflictException(`Overlaps with an existing ${overlap.status} leave (${overlap.fromDate} to ${overlap.toDate})`);
    }

    const shift = await this.getEffectiveShift(emp.id, dto.fromDate);
    const weeklyOffDays = shift?.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays;
    const holidayDates = await this.getHolidaySet(dto.fromDate, dto.toDate, emp.workLocation);
    const countedDays = countLeaveWorkingDays({
      fromDate: dto.fromDate,
      toDate: dto.toDate,
      isHalfDay: dto.isHalfDay,
      weeklyOffDays,
      holidayDates,
    });
    if (countedDays <= 0) {
      throw new BadRequestException('Selected range contains no working days (only weekends or holidays)');
    }

    const days = dto.days && dto.isHalfDay ? 0.5 : countedDays;
    const allowNegative = cfg ? cfg.allowNegativeBalance : dto.type === LeaveType.UNPAID;
    const leaveYear = parseInt(dto.fromDate.slice(0, 4), 10);
    await this.syncEmployeeTypeBalance(emp, leaveYear, dto.type, true);
    await this.checkBalance(emp.id, dto.type, dto.fromDate.slice(0, 4), days, allowNegative);

    const leave = this.leaveRepo.create({
      employeeId: emp.id,
      type: dto.type,
      fromDate: dto.fromDate,
      toDate: dto.toDate,
      days,
      requestedDays: days,
      approvedFromDate: null,
      approvedToDate: null,
      isHalfDay: !!dto.isHalfDay,
      halfDayPeriod: dto.isHalfDay ? (dto.halfDayPeriod ?? 'first_half') : null,
      attachmentUrl: dto.attachmentUrl ?? null,
      reason: dto.reason ?? null,
      createdBy: actor.id,
      status: LeaveStatus.PENDING,
      approvalLevel: 0,
      requiredLevels: 2,
    });
    const saved = await this.leaveRepo.save(leave);
    await this.audit.log({ action: 'leave_request.create', actor, entity: 'leave_request', entityId: saved.id, after: toPlain(saved), meta });

    // Notify HR / approvers (and manager + delegates if linked)
    const msg = `${empName(emp)} (${emp.employeeNo}) requested ${days} day(s) of ${LEAVE_LABELS[dto.type] ?? dto.type} (${dto.fromDate} to ${dto.toDate}).`;
    if (emp.managerId) {
      await this.notifications.notifyEmployees([emp.managerId], {
        category: 'leave',
        action: 'leave.submitted',
        title: 'Leave approval needed (Stage 1: HR / Manager)',
        message: msg,
        link: '/leave',
        actor,
        entity: 'leave_request',
        entityId: saved.id,
      });
      const mgrUser = await this.userRepo.findOne({ where: { employeeId: emp.managerId }, select: { id: true } });
      if (mgrUser) {
        const delegates = await this.getActiveDelegatesForUser(mgrUser.id, today());
        if (delegates.length) {
          await this.notifications.notifyUsers(delegates, {
            category: 'leave',
            action: 'leave.delegated',
            title: 'Delegated leave approval (Stage 1)',
            message: msg,
            link: '/leave',
            actor,
            entity: 'leave_request',
            entityId: saved.id,
          });
        }
      }
    }
    await this.notifications.notifyWithPermission('leave:approve', {
      category: 'leave',
      action: 'leave.submitted',
      title: 'New leave request (Stage 1: HR / Manager)',
      message: msg,
      link: '/leave',
      actor,
      entity: 'leave_request',
      entityId: saved.id,
    });

    return this.getLeaveRequest(saved.id, actor);
  }

  async updateLeaveRequest(actor: AuthUser, id: string, dto: UpdateLeaveRequestDto, meta: RequestMeta = {}) {
    const leave = await this.leaveRepo.findOne({ where: { id }, relations: ['employee'] });
    if (!leave) throw new NotFoundException('Leave request not found');
    const isOwner = actor.employeeId === leave.employeeId;
    if (!isOwner && !actor.permissions.includes('leave:write')) {
      throw new ForbiddenException('You cannot edit this leave request');
    }
    if (leave.status !== LeaveStatus.PENDING || leave.l1ApprovedBy) {
      throw new ForbiddenException('Only pending requests awaiting Stage 1 approval can be updated');
    }
    const before = toPlain(leave);

    const from = dto.fromDate ?? leave.fromDate;
    const to = dto.toDate ?? leave.toDate;
    if (from > to) throw new BadRequestException('From date cannot be after To date');
    const isHalfDay = dto.isHalfDay ?? leave.isHalfDay;
    if (isHalfDay && from !== to) throw new BadRequestException('Half-day leave must be a single date');

    const shift = await this.getEffectiveShift(leave.employeeId, from);
    const holidayDates = await this.getHolidaySet(from, to, leave.employee?.workLocation);
    const days = countLeaveWorkingDays({
      fromDate: from,
      toDate: to,
      isHalfDay,
      weeklyOffDays: shift?.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
      holidayDates,
    });
    if (days <= 0) throw new BadRequestException('Selected range contains no working days');

    Object.assign(leave, {
      ...(dto.type !== undefined ? { type: dto.type } : {}),
      fromDate: from,
      toDate: to,
      days,
      requestedDays: days,
      isHalfDay,
      ...(dto.halfDayPeriod !== undefined ? { halfDayPeriod: isHalfDay ? dto.halfDayPeriod : null } : {}),
      ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
      ...(dto.attachmentUrl !== undefined ? { attachmentUrl: dto.attachmentUrl } : {}),
    });
    const saved = await this.leaveRepo.save(leave);
    await this.audit.log({ action: 'leave_request.update', actor, entity: 'leave_request', entityId: saved.id, before, after: toPlain(saved), meta });
    return this.getLeaveRequest(saved.id, actor);
  }

  async approveRejectLeave(actor: AuthUser, id: string, dto: ApproveRejectLeaveDto, meta: RequestMeta = {}) {
    const leave = await this.leaveRepo.findOne({ where: { id }, relations: ['employee'] });
    if (!leave) throw new NotFoundException('Leave request not found');
    if (leave.status !== LeaveStatus.PENDING) throw new ForbiddenException('Only pending requests can be approved/rejected');

    const isAdmin = this.isAdminApprover(actor);
    const hasPerm = this.canApproveLeave(actor);
    const delegated = await this.isDelegateApprover(actor.id, leave.employee);
    if (!hasPerm && !delegated) {
      throw new ForbiddenException('You are not authorized to approve or reject this leave request');
    }
    if (hasPerm && !delegated && !isAdmin && actor.scope !== DataScope.ALL) {
      await this.loadScopedEmployee(leave.employeeId, actor);
    }

    const isStage2 = !!leave.l1ApprovedBy;
    const before = toPlain(leave);

    if (dto.status === LeaveStatus.REJECTED) {
      leave.status = LeaveStatus.REJECTED;
      leave.rejectedBy = actor.id;
      leave.approvedBy = actor.id;
      leave.approvedAt = new Date();
      leave.rejectionReason = dto.rejectionReason ?? 'Not approved';
      const saved = await this.leaveRepo.save(leave);
      await this.audit.log({ action: 'leave_request.rejected', actor, entity: 'leave_request', entityId: saved.id, before, after: toPlain(saved), meta });
      await this.notifications.notifyEmployees([leave.employeeId], {
        category: 'leave',
        action: 'leave.rejected',
        title: 'Leave request declined',
        message: `Your ${LEAVE_LABELS[leave.type] ?? leave.type} (${leave.fromDate} – ${leave.toDate}) was declined: ${leave.rejectionReason}.`,
        link: '/leave',
        actor,
        entity: 'leave_request',
        entityId: saved.id,
      });
      return this.getLeaveRequest(saved.id, actor);
    }

    // Compute optional approved days / date range modification (e.g. applied 3 days, approved 2 days)
    const requestedDays = round2(toNum(leave.requestedDays ?? leave.days));
    const effFrom = dto.approvedFromDate ?? leave.approvedFromDate ?? leave.fromDate;
    const effTo = dto.approvedToDate ?? leave.approvedToDate ?? leave.toDate;
    if (effFrom > effTo) {
      throw new BadRequestException('Approved From date cannot be after Approved To date');
    }

    let effDays = toNum(leave.days);
    if (dto.approvedDays !== undefined) {
      if (dto.approvedDays < 0.5 || dto.approvedDays > 365) {
        throw new BadRequestException('Approved days must be between 0.5 and 365.');
      }
      effDays = round2(dto.approvedDays);
    } else if (dto.approvedFromDate !== undefined || dto.approvedToDate !== undefined) {
      const shift = await this.getEffectiveShift(leave.employeeId, effFrom);
      const holidayDates = await this.getHolidaySet(effFrom, effTo, leave.employee?.workLocation);
      const computed = countLeaveWorkingDays({
        fromDate: effFrom,
        toDate: effTo,
        isHalfDay: leave.isHalfDay,
        weeklyOffDays: shift?.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
        holidayDates,
      });
      if (computed <= 0) {
        throw new BadRequestException('Selected approved date range contains no working days');
      }
      effDays = round2(computed);
    }

    const modText = effDays !== requestedDays ? ` (${effDays} of ${requestedDays} requested day(s))` : ` (${effDays} day(s))`;

    // Stage 1: First approver (HR, Manager, GM, AGM, Admin, or delegate) -> waits for a 2nd approver
    if (!isStage2) {
      leave.approvalLevel = 1;
      leave.requiredLevels = 2;
      leave.l1ApprovedBy = actor.id;
      leave.l1ApprovedAt = new Date();
      leave.l1ApprovedDays = effDays;
      leave.l1Note = dto.approvalNote ?? null;
      leave.approvedFromDate = effFrom;
      leave.approvedToDate = effTo;
      leave.days = effDays;
      if (leave.requestedDays === null || leave.requestedDays === undefined) {
        leave.requestedDays = requestedDays;
      }
      const saved = await this.leaveRepo.save(leave);
      await this.audit.log({ action: 'leave_request.l1_approved', actor, entity: 'leave_request', entityId: saved.id, before, after: toPlain(saved), meta });

      const approverLabel = (await this.resolveUserLabels([actor.id])).get(actor.id) ?? actor.email;
      await this.notifications.notifyWithPermission('leave:approve', {
        category: 'leave',
        action: 'leave.l2_needed',
        title: 'Leave awaiting 2nd / final approval (2/2)',
        message: `${empName(leave.employee)}'s ${LEAVE_LABELS[leave.type] ?? leave.type} (${effFrom} – ${effTo})${modText} was approved (1/2) by ${approverLabel}.`,
        link: '/leave',
        actor,
        entity: 'leave_request',
        entityId: saved.id,
      });
      await this.notifications.notifyEmployees([leave.employeeId], {
        category: 'leave',
        action: 'leave.l1_approved',
        title: 'Leave 1st approval completed (1/2)',
        message: `Approved (1/2) by ${approverLabel}${modText}. Awaiting 2nd final approval.`,
        link: '/leave',
        actor,
        entity: 'leave_request',
        entityId: saved.id,
      });
      return this.getLeaveRequest(saved.id, actor);
    }

    // Stage 2: Second / final approval (must be a DIFFERENT authorized approver — HR, GM, AGM, Manager, or Admin)
    if (leave.l1ApprovedBy === actor.id) {
      throw new ForbiddenException('You already approved Stage 1. A different approver (HR, GM/AGM, or Admin) must give final approval.');
    }

    const cfg = await this.resolveLeaveConfig(leave.employee, leave.type);
    const allowNegative = cfg ? cfg.allowNegativeBalance : leave.type === LeaveType.UNPAID;
    await this.checkBalance(leave.employeeId, leave.type, effFrom.slice(0, 4), effDays, allowNegative);

    // Final approval inside transaction -> deduct effective approved days & auto-create attendance
    await this.dataSource.transaction(async (m) => {
      leave.l2ApprovedBy = actor.id;
      leave.l2ApprovedAt = new Date();
      leave.l2Note = dto.approvalNote ?? null;
      leave.approvedFromDate = effFrom;
      leave.approvedToDate = effTo;
      leave.days = effDays;
      leave.approvalLevel = 2;
      leave.requiredLevels = 2;
      leave.status = LeaveStatus.APPROVED;
      leave.approvedBy = actor.id;
      leave.approvedAt = new Date();
      await m.save(LeaveRequest, leave);

      await this.updateBalanceOnApproval(m, leave.employeeId, leave.type, effFrom.slice(0, 4), effDays);
      await this.createAttendanceForLeave(m, leave);
    });

    await this.audit.log({ action: 'leave_request.approved', actor, entity: 'leave_request', entityId: leave.id, before, after: toPlain(leave), meta });
    const l2Label = (await this.resolveUserLabels([actor.id])).get(actor.id) ?? actor.email;
    await this.notifications.notifyEmployees([leave.employeeId], {
      category: 'leave',
      action: 'leave.approved',
      title: 'Leave request approved (2/2)',
      message: `Your ${LEAVE_LABELS[leave.type] ?? leave.type} (${effFrom} to ${effTo})${modText} received final approval from ${l2Label}.`,
      link: '/leave',
      actor,
      entity: 'leave_request',
      entityId: leave.id,
    });
    return this.getLeaveRequest(leave.id, actor);
  }

  async cancelLeave(actor: AuthUser, id: string, meta: RequestMeta = {}) {
    const leave = await this.leaveRepo.findOne({ where: { id }, relations: ['employee'] });
    if (!leave) throw new NotFoundException('Leave request not found');
    const isOwner = actor.employeeId === leave.employeeId;
    if (!isOwner && !actor.permissions.includes('leave:write')) {
      throw new ForbiddenException('You cannot cancel this leave request');
    }
    if (![LeaveStatus.PENDING, LeaveStatus.APPROVED].includes(leave.status)) {
      throw new BadRequestException('Only pending or approved leave requests can be cancelled');
    }
    const before = toPlain(leave);
    const wasApproved = leave.status === LeaveStatus.APPROVED;

    await this.dataSource.transaction(async (m) => {
      if (wasApproved) {
        await this.reverseBalanceOnCancel(m, leave.employeeId, leave.type, leave.fromDate.slice(0, 4), toNum(leave.days));
        await m.delete(AttendanceRecord, { leaveRequestId: leave.id });
      }
      leave.status = LeaveStatus.CANCELLED;
      await m.save(LeaveRequest, leave);
    });

    await this.audit.log({ action: 'leave_request.cancel', actor, entity: 'leave_request', entityId: leave.id, before, after: toPlain(leave), meta });
    if (!isOwner) {
      await this.notifications.notifyEmployees([leave.employeeId], {
        category: 'leave',
        action: 'leave.cancelled',
        title: 'Leave request cancelled',
        message: `Your ${LEAVE_LABELS[leave.type] ?? leave.type} (${leave.fromDate} – ${leave.toDate}) was cancelled by ${actor.email}.`,
        link: '/leave',
        actor,
        entity: 'leave_request',
        entityId: leave.id,
      });
    }
    return this.getLeaveRequest(leave.id, actor);
  }

  async listLeaveRequests(query: ListLeaveRequestsDto, user: AuthUser) {
    this.assertCanViewLeave(user);
    const { page = 1, limit = 20, search, type, status, employeeId, departmentId, designationId, month, fromDate, toDate } = query;
    const qb = this.leaveRepo
      .createQueryBuilder('l')
      .innerJoinAndSelect('l.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig');

    await this.scope.apply(qb as never, 'e', user);

    if (search) {
      const t = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere('(e.firstName ILIKE :t OR e.lastName ILIKE :t OR e.employeeNo ILIKE :t OR l.reason ILIKE :t)', { t });
    }
    if (type) qb.andWhere('l.type = :type', { type });
    if (status) qb.andWhere('l.status = :status', { status });
    if (employeeId) qb.andWhere('l.employeeId = :employeeId', { employeeId });
    if (departmentId) qb.andWhere('e.departmentId = :departmentId', { departmentId });
    if (designationId) qb.andWhere('e.designationId = :designationId', { designationId });
    if (month) {
      const { from, to } = monthRange(month);
      qb.andWhere('l.fromDate <= :to AND l.toDate >= :from', { from, to });
    }
    if (fromDate) qb.andWhere('l.toDate >= :fromDate', { fromDate });
    if (toDate) qb.andWhere('l.fromDate <= :toDate', { toDate });

    qb.orderBy('l.createdAt', 'DESC');
    const [rows, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return toPage(await this.decorateLeaves(rows), total, page, limit);
  }

  async listDelegatedPendingLeaves(user: AuthUser) {
    const delegations = await this.delegationRepo.find({
      where: {
        delegateUserId: user.id,
        isActive: true,
        fromDate: LessThanOrEqual(today()),
        toDate: MoreThanOrEqual(today()),
      },
    });
    if (!delegations.length) return [];
    const delegatorUsers = await this.userRepo.find({
      where: { id: In(delegations.map((d) => d.delegatorUserId)) },
      select: { employeeId: true },
    });
    const managerEmpIds = delegatorUsers.map((u) => u.employeeId).filter((x): x is string => !!x);
    if (!managerEmpIds.length) return [];

    const rows = await this.leaveRepo
      .createQueryBuilder('l')
      .innerJoinAndSelect('l.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('l.status = :st', { st: LeaveStatus.PENDING })
      .andWhere('l.l1ApprovedBy IS NULL')
      .andWhere('e.managerId IN (:...mids)', { mids: managerEmpIds })
      .orderBy('l.createdAt', 'DESC')
      .getMany();
    return this.decorateLeaves(rows);
  }

  async getLeaveRequest(id: string, user?: AuthUser) {
    const qb = this.leaveRepo
      .createQueryBuilder('l')
      .leftJoinAndSelect('l.employee', 'e')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('l.id = :id', { id });
    if (user) {
      this.assertCanViewLeave(user);
      const leave = await qb.getOne();
      if (!leave) throw new NotFoundException('Leave request not found');
      const delegated = await this.isDelegateApprover(user.id, leave.employee);
      if (!delegated) await this.loadScopedEmployee(leave.employeeId, user);
      return (await this.decorateLeaves([leave]))[0];
    }
    const leave = await qb.getOne();
    if (!leave) throw new NotFoundException('Leave request not found');
    return (await this.decorateLeaves([leave]))[0];
  }

  async getTeamLeaveCalendar(user: AuthUser, month?: string, departmentId?: string) {
    this.assertCanViewLeave(user);
    const m = monthRange(month);
    const qb = this.leaveRepo
      .createQueryBuilder('l')
      .innerJoinAndSelect('l.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd')
      .where('l.status IN (:...sts)', { sts: [LeaveStatus.APPROVED, LeaveStatus.PENDING] })
      .andWhere('l.fromDate <= :to AND l.toDate >= :from', { from: m.from, to: m.to });
    await this.scope.apply(qb as never, 'e', user);
    if (departmentId) qb.andWhere('e.departmentId = :departmentId', { departmentId });
    const [leaves, holidays] = await Promise.all([
      qb.orderBy('l.fromDate', 'ASC').getMany(),
      this.holidayRepo.find({ where: { date: Between(m.from, m.to) }, order: { date: 'ASC' } }),
    ]);
    return {
      month: m.month,
      from: m.from,
      to: m.to,
      leaves: await this.decorateLeaves(leaves),
      holidays,
    };
  }

  // ==================== Delegations (LVA-03) ====================

  async listDelegations(user: AuthUser) {
    const qb = this.delegationRepo.createQueryBuilder('d').orderBy('d.createdAt', 'DESC');
    if (user.scope !== DataScope.ALL) {
      qb.where('d.delegatorUserId = :uid OR d.delegateUserId = :uid', { uid: user.id });
    }
    const rows = await qb.getMany();
    const uids = [...new Set(rows.flatMap((r) => [r.delegatorUserId, r.delegateUserId]))];
    const users = uids.length ? await this.userRepo.find({ where: { id: In(uids) }, select: { id: true, email: true } }) : [];
    const emailById = new Map(users.map((u) => [u.id, u.email]));
    return rows.map((r) => ({
      ...r,
      delegatorEmail: emailById.get(r.delegatorUserId) ?? '—',
      delegateEmail: emailById.get(r.delegateUserId) ?? '—',
    }));
  }

  async createDelegation(actor: AuthUser, dto: CreateDelegationDto, meta: RequestMeta) {
    if (dto.fromDate > dto.toDate) throw new BadRequestException('fromDate cannot be after toDate');
    if (dto.delegateUserId === actor.id) throw new BadRequestException('Cannot delegate to yourself');
    const delegate = await this.userRepo.findOne({ where: { id: dto.delegateUserId } });
    if (!delegate) throw new BadRequestException('Delegate user not found');
    const saved = await this.delegationRepo.save(
      this.delegationRepo.create({
        delegatorUserId: actor.id,
        delegateUserId: dto.delegateUserId,
        fromDate: dto.fromDate,
        toDate: dto.toDate,
        isActive: true,
      }),
    );
    await this.audit.log({ action: 'leave.delegation.create', actor, entity: 'approval_delegation', entityId: saved.id, after: toPlain(saved), meta });
    await this.notifications.notifyUsers([dto.delegateUserId], {
      category: 'leave',
      action: 'leave.delegation.assigned',
      title: 'Leave approval delegated to you',
      message: `${actor.email} delegated leave approvals to you from ${dto.fromDate} to ${dto.toDate}.`,
      link: '/leave',
      actor,
      entity: 'approval_delegation',
      entityId: saved.id,
    });
    return saved;
  }

  async listDelegateCandidates(actor: AuthUser) {
    const users = await this.userRepo.find({ where: { status: UserStatus.ACTIVE }, order: { email: 'ASC' }, select: { id: true, email: true, employeeId: true } });
    return users.filter((u) => u.id !== actor.id).map((u) => ({ id: u.id, email: u.email, employeeId: u.employeeId }));
  }

  async deactivateDelegation(actor: AuthUser, id: string, meta: RequestMeta) {
    const d = await this.delegationRepo.findOne({ where: { id } });
    if (!d) throw new NotFoundException('Delegation not found');
    if (d.delegatorUserId !== actor.id && !actor.permissions.includes('leave:write')) {
      throw new ForbiddenException('You cannot modify this delegation');
    }
    await this.delegationRepo.update(id, { isActive: false });
    await this.audit.log({ action: 'leave.delegation.deactivate', actor, entity: 'approval_delegation', entityId: id, meta });
  }

  // ==================== Leave Balances ====================

  async getBalances(employeeId: string, year?: number, user?: AuthUser) {
    const emp = user
      ? await this.loadScopedEmployee(employeeId, user)
      : await this.employeeRepo.findOne({ where: { id: employeeId, deletedAt: IsNull() } });
    const y = year || new Date().getFullYear();
    if (emp && y >= new Date().getFullYear() - 1) {
      await this.ensureEmployeeYearBalances(emp, y, true);
    }
    const rows = await this.balanceRepo.find({ where: { employeeId, year: y }, order: { type: 'ASC' } });
    return rows.map((r) => ({ ...r, typeLabel: LEAVE_LABELS[r.type] ?? r.type }));
  }

  async upsertBalances(actor: AuthUser, dto: BulkLeaveBalanceDto, meta: RequestMeta = {}) {
    const results = [];
    for (const b of dto.balances) {
      await this.loadScopedEmployee(b.employeeId, actor);
      let balance = await this.balanceRepo.findOneBy({ employeeId: b.employeeId, year: b.year, type: b.type });
      const before = balance ? toPlain(balance) : null;
      if (!balance) {
        balance = this.balanceRepo.create({ ...b, carriedForward: b.carriedForward ?? 0, taken: 0, balance: toNum(b.entitled) + toNum(b.carriedForward) });
      } else {
        balance.entitled = b.entitled;
        balance.carriedForward = b.carriedForward ?? 0;
        balance.balance = round2(toNum(b.entitled) + toNum(b.carriedForward) - toNum(balance.taken));
      }
      await this.balanceRepo.save(balance);
      await this.audit.log({ action: 'leave_balance.upsert', actor, entity: 'leave_balance', entityId: balance.id, before, after: toPlain(balance), meta });
      results.push({ ...balance, typeLabel: LEAVE_LABELS[balance.type] ?? balance.type });
    }
    return results;
  }

  async updateBalance(actor: AuthUser, id: string, dto: UpdateLeaveBalanceDto, meta: RequestMeta = {}) {
    const balance = await this.balanceRepo.findOneByOrFail({ id });
    await this.loadScopedEmployee(balance.employeeId, actor);
    const before = toPlain(balance);
    if (dto.entitled !== undefined) balance.entitled = dto.entitled;
    if (dto.carriedForward !== undefined) balance.carriedForward = dto.carriedForward;
    balance.balance = round2(toNum(balance.entitled) + toNum(balance.carriedForward) - toNum(balance.taken));
    const saved = await this.balanceRepo.save(balance);
    await this.audit.log({ action: 'leave_balance.update', actor, entity: 'leave_balance', entityId: saved.id, before, after: toPlain(saved), meta });
    return { ...saved, typeLabel: LEAVE_LABELS[saved.type] ?? saved.type };
  }

  // ==================== Shifts & Swaps (B.2) ====================

  async listShifts() {
    return this.shiftRepo.find({ order: { code: 'ASC' } });
  }

  async createShift(actor: AuthUser, dto: SaveShiftDto, meta: RequestMeta) {
    if (await this.shiftRepo.exists({ where: { code: dto.code } })) {
      throw new ConflictException(`Shift code ${dto.code} already exists`);
    }
    const saved = await this.shiftRepo.save(this.shiftRepo.create(dto as Partial<Shift>));
    await this.audit.log({ action: 'shift.create', actor, entity: 'shift', entityId: saved.id, after: toPlain(saved), meta });
    return saved;
  }

  async updateShift(actor: AuthUser, id: string, dto: UpdateShiftDto, meta: RequestMeta) {
    const shift = await this.shiftRepo.findOneBy({ id });
    if (!shift) throw new NotFoundException('Shift not found');
    const before = toPlain(shift);
    Object.assign(shift, Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)));
    const saved = await this.shiftRepo.save(shift);
    const recalc = await this.recalculateAttendanceRecords({ shiftId: saved.id });
    await this.audit.log({
      action: 'shift.update',
      actor,
      entity: 'shift',
      entityId: id,
      before,
      after: { ...toPlain(saved), recalculated: recalc.recalculated },
      meta,
    });
    return { ...saved, recalculated: recalc.recalculated };
  }

  async listShiftAssignments(user: AuthUser, query: { employeeId?: string; departmentId?: string }) {
    const qb = this.shiftAssignRepo
      .createQueryBuilder('sa')
      .leftJoinAndSelect('sa.shift', 's')
      .innerJoinAndSelect('sa.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd');
    await this.scope.apply(qb as never, 'e', user);
    if (query.employeeId) qb.andWhere('sa.employeeId = :eid', { eid: query.employeeId });
    if (query.departmentId) qb.andWhere('e.departmentId = :did', { did: query.departmentId });
    const rows = await qb.orderBy('sa.effectiveFrom', 'DESC').getMany();
    return rows.map((r) => ({
      ...r,
      employeeNo: r.employee?.employeeNo ?? '—',
      employeeName: empName(r.employee),
      department: r.employee?.department?.name ?? null,
      shiftName: r.shift?.name ?? '—',
      shiftCode: r.shift?.code ?? '—',
    }));
  }

  async bulkAssignShift(actor: AuthUser, dto: BulkAssignShiftDto, meta: RequestMeta) {
    const shift = await this.shiftRepo.findOneBy({ id: dto.shiftId });
    if (!shift) throw new NotFoundException('Shift not found');
    if (dto.effectiveTo && dto.effectiveTo < dto.effectiveFrom) {
      throw new BadRequestException('effectiveTo cannot be before effectiveFrom');
    }

    const qb = this.employeeRepo.createQueryBuilder('e').where('e.deletedAt IS NULL AND e.status IN (:...st)', {
      st: [EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE],
    });
    if (dto.employeeIds?.length) qb.andWhere('e.id IN (:...ids)', { ids: dto.employeeIds });
    else if (dto.departmentId) qb.andWhere('e.departmentId = :did', { did: dto.departmentId });
    else throw new BadRequestException('Select employees or a department');
    await this.scope.apply(qb, 'e', actor);

    const targets = await qb.getMany();
    if (!targets.length) throw new BadRequestException('No matching employees found');

    const created = await this.shiftAssignRepo.save(
      targets.map((emp) =>
        this.shiftAssignRepo.create({
          employeeId: emp.id,
          shiftId: shift.id,
          effectiveFrom: dto.effectiveFrom,
          effectiveTo: dto.effectiveTo ?? null,
          assignedBy: actor.id,
          remarks: dto.remarks ?? null,
        }),
      ),
    );
    const recalc = await this.recalculateAttendanceRecords({
      employeeIds: targets.map((t) => t.id),
      fromDate: dto.effectiveFrom,
      toDate: dto.effectiveTo ?? undefined,
    });
    await this.audit.log({
      action: 'shift.assign',
      actor,
      entity: 'shift_assignment',
      after: { shiftId: shift.id, count: created.length, recalculated: recalc.recalculated },
      meta,
    });
    await this.notifications.notifyEmployees(
      targets.map((t) => t.id),
      {
        category: 'attendance',
        action: 'shift.assigned',
        title: 'Shift assigned',
        message: `You were assigned to ${shift.name} (${shift.startTime}–${shift.endTime}) effective ${dto.effectiveFrom}.`,
        link: '/attendance',
        actor,
        entity: 'shift',
        entityId: shift.id,
      },
    );
    return { assigned: created.length, recalculated: recalc.recalculated };
  }

  async listShiftSwaps(user: AuthUser) {
    const qb = this.swapRepo
      .createQueryBuilder('sr')
      .innerJoinAndSelect('sr.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('sr.targetEmployee', 'te')
      .leftJoinAndSelect('sr.requestedShift', 's')
      .leftJoinAndSelect('e.department', 'd');
    await this.scope.apply(qb as never, 'e', user);
    const rows = await qb.orderBy('sr.createdAt', 'DESC').getMany();
    return rows.map((r) => ({
      ...r,
      employeeNo: r.employee?.employeeNo ?? '—',
      employeeName: empName(r.employee),
      targetEmployeeName: r.targetEmployee ? empName(r.targetEmployee) : null,
      requestedShiftName: r.requestedShift ? `${r.requestedShift.name} (${r.requestedShift.startTime}–${r.requestedShift.endTime})` : '—',
    }));
  }

  async createShiftSwap(actor: AuthUser, dto: CreateShiftSwapDto, meta: RequestMeta) {
    if (!actor.employeeId) throw new BadRequestException('Your user is not linked to an employee profile');
    const shift = await this.shiftRepo.findOneBy({ id: dto.requestedShiftId });
    if (!shift) throw new NotFoundException('Requested shift not found');
    if (dto.endDate && dto.endDate < dto.swapDate) throw new BadRequestException('endDate cannot be before swapDate');

    const saved = await this.swapRepo.save(
      this.swapRepo.create({
        employeeId: actor.employeeId,
        targetEmployeeId: dto.targetEmployeeId ?? null,
        requestedShiftId: shift.id,
        swapDate: dto.swapDate,
        endDate: dto.endDate ?? null,
        reason: dto.reason ?? null,
        status: ApprovalStatus.PENDING,
      }),
    );
    await this.audit.log({ action: 'shift_swap.create', actor, entity: 'shift_swap', entityId: saved.id, after: toPlain(saved), meta });
    const emp = await this.employeeRepo.findOneBy({ id: actor.employeeId });
    const msg = `${empName(emp)} requested a ${dto.targetEmployeeId ? 'shift swap' : 'temporary shift change'} to ${shift.name} on ${dto.swapDate}.`;
    await this.notifications.notifyWithPermission('attendance:approve', {
      category: 'attendance',
      action: 'shift_swap.submitted',
      title: 'Shift change request',
      message: msg,
      link: '/attendance',
      actor,
      entity: 'shift_swap',
      entityId: saved.id,
    });
    return saved;
  }

  async reviewShiftSwap(actor: AuthUser, id: string, dto: ReviewDecisionDto, meta: RequestMeta) {
    const req = await this.swapRepo.findOne({ where: { id }, relations: ['employee', 'requestedShift'] });
    if (!req) throw new NotFoundException('Shift swap request not found');
    if (req.status !== ApprovalStatus.PENDING) throw new BadRequestException('Request has already been reviewed');
    await this.loadScopedEmployee(req.employeeId, actor);

    req.status = dto.status;
    req.reviewedBy = actor.id;
    req.reviewedAt = new Date();
    req.reviewNote = dto.reviewNote ?? null;
    await this.swapRepo.save(req);

    if (dto.status === ApprovalStatus.APPROVED) {
      await this.shiftAssignRepo.save(
        this.shiftAssignRepo.create({
          employeeId: req.employeeId,
          shiftId: req.requestedShiftId,
          effectiveFrom: req.swapDate,
          effectiveTo: req.endDate ?? req.swapDate,
          assignedBy: actor.id,
          remarks: `Approved shift ${req.targetEmployeeId ? 'swap' : 'change'}: ${req.reason ?? ''}`.trim(),
        }),
      );
    }

    await this.audit.log({ action: `shift_swap.${dto.status}`, actor, entity: 'shift_swap', entityId: id, after: { status: dto.status }, meta });
    await this.notifications.notifyEmployees([req.employeeId, req.targetEmployeeId], {
      category: 'attendance',
      action: `shift_swap.${dto.status}`,
      title: `Shift change ${dto.status}`,
      message: `Shift change to ${req.requestedShift?.name ?? 'requested shift'} on ${req.swapDate} was ${dto.status}.`,
      link: '/attendance',
      actor,
      entity: 'shift_swap',
      entityId: id,
    });
    return req;
  }

  // ==================== Holidays (B.7) ====================

  async listHolidays(year?: number) {
    if (year) {
      return this.holidayRepo.find({ where: { date: Between(`${year}-01-01`, `${year}-12-31`) }, order: { date: 'ASC' } });
    }
    return this.holidayRepo.find({ order: { date: 'ASC' } });
  }

  async createHoliday(actor: AuthUser, dto: SaveHolidayDto, meta: RequestMeta) {
    const saved = await this.holidayRepo.save(this.holidayRepo.create(dto as Partial<Holiday>));
    const recalc = await this.recalculateAttendanceRecords({ dates: [saved.date] });
    await this.audit.log({ action: 'holiday.create', actor, entity: 'holiday', entityId: saved.id, after: { ...toPlain(saved), recalculated: recalc.recalculated }, meta });
    return { ...saved, recalculated: recalc.recalculated };
  }

  async updateHoliday(actor: AuthUser, id: string, dto: UpdateHolidayDto, meta: RequestMeta) {
    const h = await this.holidayRepo.findOneBy({ id });
    if (!h) throw new NotFoundException('Holiday not found');
    const prevDate = h.date;
    Object.assign(h, Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)));
    const saved = await this.holidayRepo.save(h);
    const recalc = await this.recalculateAttendanceRecords({ dates: [...new Set([prevDate, saved.date])] });
    await this.audit.log({ action: 'holiday.update', actor, entity: 'holiday', entityId: id, after: { ...toPlain(saved), recalculated: recalc.recalculated }, meta });
    return { ...saved, recalculated: recalc.recalculated };
  }

  async deleteHoliday(actor: AuthUser, id: string, meta: RequestMeta) {
    const h = await this.holidayRepo.findOneBy({ id });
    if (!h) throw new NotFoundException('Holiday not found');
    const oldDate = h.date;
    await this.holidayRepo.remove(h);
    await this.recalculateAttendanceRecords({ dates: [oldDate] });
    await this.audit.log({ action: 'holiday.delete', actor, entity: 'holiday', entityId: id, before: toPlain(h), meta });
  }

  // ==================== Overtime Rules & Requests (B.3/B.4) ====================

  async listOvertimeRules() {
    return this.otRuleRepo.find({ order: { createdAt: 'ASC' } });
  }

  async createOvertimeRule(actor: AuthUser, dto: SaveOvertimeRuleDto, meta: RequestMeta) {
    const saved = await this.otRuleRepo.save(this.otRuleRepo.create(dto as Partial<OvertimeRule>));
    const recalc = await this.recalculateAttendanceRecords();
    await this.audit.log({ action: 'overtime_rule.create', actor, entity: 'overtime_rule', entityId: saved.id, after: { ...toPlain(saved), recalculated: recalc.recalculated }, meta });
    return { ...saved, recalculated: recalc.recalculated };
  }

  async updateOvertimeRule(actor: AuthUser, id: string, dto: UpdateOvertimeRuleDto, meta: RequestMeta) {
    const r = await this.otRuleRepo.findOneBy({ id });
    if (!r) throw new NotFoundException('Overtime rule not found');
    Object.assign(r, Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)));
    const saved = await this.otRuleRepo.save(r);
    const recalc = await this.recalculateAttendanceRecords();
    await this.audit.log({ action: 'overtime_rule.update', actor, entity: 'overtime_rule', entityId: id, after: { ...toPlain(saved), recalculated: recalc.recalculated }, meta });
    return { ...saved, recalculated: recalc.recalculated };
  }

  async listOvertimeRequests(user: AuthUser, month?: string) {
    const qb = this.otReqRepo
      .createQueryBuilder('ot')
      .innerJoinAndSelect('ot.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd');
    await this.scope.apply(qb as never, 'e', user);
    if (month) {
      const { from, to } = monthRange(month);
      qb.andWhere('ot.date BETWEEN :from AND :to', { from, to });
    }
    const rows = await qb.orderBy('ot.date', 'DESC').getMany();
    return rows.map((r) => ({
      ...r,
      employeeNo: r.employee?.employeeNo ?? '—',
      employeeName: empName(r.employee),
      department: r.employee?.department?.name ?? null,
    }));
  }

  async createOvertimeRequest(actor: AuthUser, dto: CreateOvertimeRequestDto, meta: RequestMeta) {
    const empId = dto.employeeId && actor.permissions.includes('attendance:write') ? dto.employeeId : actor.employeeId;
    if (!empId) throw new BadRequestException('No employee linked to request');
    const emp = await this.loadScopedEmployee(empId, actor);
    const rule = await this.getOtRuleForEmployee(emp);

    const dailyMax = toNum(rule?.dailyLimitHours ?? 4);
    if (dto.hours > dailyMax) {
      throw new BadRequestException(`Requested hours exceed daily overtime limit (${dailyMax} hrs)`);
    }

    // Weekly and monthly limit check (OVT-03)
    const { from: mFrom, to: mTo } = monthRange(dto.date.slice(0, 7));
    const weekStart = addDays(dto.date, -6);
    const existingMonth = await this.otReqRepo.find({
      where: { employeeId: emp.id, date: Between(mFrom, mTo), status: In([ApprovalStatus.PENDING, ApprovalStatus.APPROVED]) },
    });
    const monthUsed = existingMonth.reduce((s, x) => s + toNum(x.hours), 0);
    const monthlyMax = toNum(rule?.monthlyLimitHours ?? 48);
    if (monthUsed + dto.hours > monthlyMax) {
      throw new BadRequestException(`Exceeds monthly overtime limit (${monthlyMax} hrs; used/pending: ${monthUsed} hrs)`);
    }
    const weekUsed = existingMonth.filter((x) => x.date >= weekStart && x.date <= dto.date).reduce((s, x) => s + toNum(x.hours), 0);
    const weeklyMax = toNum(rule?.weeklyLimitHours ?? 16);
    if (weekUsed + dto.hours > weeklyMax) {
      throw new BadRequestException(`Exceeds weekly overtime limit (${weeklyMax} hrs)`);
    }

    const shift = await this.getEffectiveShift(emp.id, dto.date);
    const holidays = await this.getHolidaySet(dto.date, dto.date, emp.workLocation);
    const dayType = dayTypeForDate(dto.date, shift?.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays, holidays);
    const rateMultiplier =
      dayType === 'holiday'
        ? toNum(rule?.holidayRate ?? 2.5)
        : dayType === 'weekend'
          ? toNum(rule?.weekendRate ?? 2.0)
          : toNum(rule?.weekdayRate ?? 1.5);

    const saved = await this.otReqRepo.save(
      this.otReqRepo.create({
        employeeId: emp.id,
        date: dto.date,
        hours: dto.hours,
        dayType,
        rateMultiplier,
        reason: dto.reason ?? null,
        status: ApprovalStatus.PENDING,
      }),
    );
    await this.audit.log({ action: 'overtime.create', actor, entity: 'overtime_request', entityId: saved.id, after: toPlain(saved), meta });
    await this.notifications.notifyWithPermission('attendance:approve', {
      category: 'attendance',
      action: 'overtime.submitted',
      title: 'Overtime request submitted',
      message: `${empName(emp)} (${emp.employeeNo}) requested ${dto.hours}h overtime on ${dto.date} (${dayType}, ${rateMultiplier}x).`,
      link: '/attendance',
      actor,
      entity: 'overtime_request',
      entityId: saved.id,
    });
    return saved;
  }

  async reviewOvertimeRequest(actor: AuthUser, id: string, dto: ReviewDecisionDto, meta: RequestMeta) {
    const req = await this.otReqRepo.findOne({ where: { id }, relations: ['employee'] });
    if (!req) throw new NotFoundException('Overtime request not found');
    if (req.status !== ApprovalStatus.PENDING) throw new BadRequestException('Already reviewed');
    await this.loadScopedEmployee(req.employeeId, actor);

    req.status = dto.status;
    req.reviewedBy = actor.id;
    req.reviewedAt = new Date();
    req.reviewNote = dto.reviewNote ?? null;
    await this.otReqRepo.save(req);

    if (dto.status === ApprovalStatus.APPROVED) {
      const existingAtt = await this.attendanceRepo.findOneBy({ employeeId: req.employeeId, date: req.date });
      if (existingAtt) {
        existingAtt.overtimeHours = toNum(req.hours);
        await this.attendanceRepo.save(existingAtt);
      }
    }

    await this.audit.log({ action: `overtime.${dto.status}`, actor, entity: 'overtime_request', entityId: id, after: { status: dto.status }, meta });
    await this.notifications.notifyEmployees([req.employeeId], {
      category: 'attendance',
      action: `overtime.${dto.status}`,
      title: `Overtime request ${dto.status}`,
      message: `Your ${req.hours}h overtime request for ${req.date} was ${dto.status}.`,
      link: '/attendance',
      actor,
      entity: 'overtime_request',
      entityId: id,
    });
    return req;
  }

  // ==================== Attendance: Web Check-In/Out, Biometric, Manual, Corrections (B.1 & B.3) ====================

  private extractMainAddress(raw: string | null | undefined, maxLen = 42): string {
    if (!raw) return '';
    const withoutCoords = raw.replace(/\s*\(-?\d+\.\d+,\s*-?\d+\.\d+\)\s*$/, '').trim();
    if (!withoutCoords) return raw.trim().slice(0, maxLen);
    if (/^GPS\b/i.test(withoutCoords)) return raw.trim().slice(0, maxLen);
    const noiseRe = /^(bangladesh|\d{4,6}|.*\b(division|district|metropolitan|zila|upazila)\b.*)$/i;
    const parts = withoutCoords
      .split(',')
      .map((p) => p.replace(/…$/, '').trim())
      .filter((p) => p.length > 0 && !noiseRe.test(p));
    const unique: string[] = [];
    for (const p of parts) {
      if (!unique.some((u) => u.toLowerCase() === p.toLowerCase())) unique.push(p);
      if (unique.length >= 3) break;
    }
    const short = unique.length ? unique.join(', ') : withoutCoords;
    return short.length > maxLen ? `${short.slice(0, maxLen - 1).trimEnd()}…` : short;
  }

  private async resolveGpsAddress(lat: number, lng: number, fallbackLabel?: string): Promise<string> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new BadRequestException('Valid GPS coordinates are required to check in or check out. Please enable location access.');
    }
    const coordTag = `(${lat.toFixed(5)}, ${lng.toFixed(5)})`;
    const formatCap = (label: string) => {
      const compact = this.extractMainAddress(label, 70);
      if (!compact || /^GPS\b/i.test(compact)) return `GPS ${coordTag}`;
      return `${compact} ${coordTag}`.slice(0, 255);
    };

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'SmartPropertiesHR/1.0', 'Accept-Language': 'en' },
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          display_name?: string;
          address?: {
            road?: string;
            neighbourhood?: string;
            quarter?: string;
            suburb?: string;
            city_district?: string;
            city?: string;
            town?: string;
            village?: string;
          };
        };
        const a = json?.address;
        const structured = a
          ? [a.road, a.neighbourhood ?? a.quarter ?? a.suburb, a.city ?? a.town ?? a.village ?? a.city_district]
              .filter(Boolean)
              .join(', ')
          : '';
        if (structured) return formatCap(structured);
        if (json?.display_name) return formatCap(json.display_name);
      }
    } catch {
      // Fall back cleanly if outbound network / geocoding is unavailable
    }
    return fallbackLabel ? formatCap(fallbackLabel) : `GPS ${coordTag}`;
  }

  async webCheckIn(actor: AuthUser, dto: WebCheckDto, meta: RequestMeta) {
    if (!actor.employeeId) throw new BadRequestException('Your account is not linked to an employee profile');
    const emp = await this.employeeRepo.findOneByOrFail({ id: actor.employeeId });
    const resolvedLocation = await this.resolveGpsAddress(dto.latitude, dto.longitude, dto.location);
    const { date: dateStr, time: nowTime } = localDateTime();

    const existing = await this.attendanceRepo.findOneBy({ employeeId: emp.id, date: dateStr });
    if (existing?.checkIn) throw new ConflictException(`Already checked in today at ${existing.checkIn}`);

    const shift = await this.getEffectiveShift(emp.id, dateStr);
    const holidays = await this.getHolidaySet(dateStr, dateStr, emp.workLocation);
    const otRule = await this.getOtRuleForEmployee(emp);
    const shiftTiming: ShiftTiming = shift
      ? {
          startTime: shift.startTime,
          endTime: shift.endTime,
          graceMinutes: shift.graceMinutes,
          breakMinutes: shift.breakMinutes,
          isNightShift: shift.isNightShift,
          weeklyOffDays: shift.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
        }
      : DEFAULT_SHIFT;
    const dayType = dayTypeForDate(dateStr, shiftTiming.weeklyOffDays, holidays);
    const evalRes = evaluateShiftAttendance({ checkIn: nowTime, checkOut: null, shift: shiftTiming, dayType, otPolicy: otRule });

    const record = existing ?? this.attendanceRepo.create({ employeeId: emp.id, date: dateStr });
    record.shiftId = shift?.id ?? null;
    record.source = AttendanceSource.WEB;
    record.checkIn = nowTime;
    record.checkInIp = meta.ip ?? null;
    record.checkInLocation = resolvedLocation;
    record.status = evalRes.status;
    record.lateMinutes = evalRes.lateMinutes;
    if (dto.remarks) record.remarks = dto.remarks;
    record.recordedBy = actor.id;

    const saved = await this.attendanceRepo.save(record);
    await this.audit.log({ action: 'attendance.web_check_in', actor, entity: 'attendance_record', entityId: saved.id, after: toPlain(saved), meta });
    if (saved.status === AttendanceStatus.LATE) {
      await this.checkRepeatedLateness(emp, dateStr, actor);
    }
    return this.decorateAttendance({ ...saved, employee: emp } as AttendanceRecord);
  }

  async webCheckOut(actor: AuthUser, dto: WebCheckDto, meta: RequestMeta) {
    if (!actor.employeeId) throw new BadRequestException('Your account is not linked to an employee profile');
    const emp = await this.employeeRepo.findOneByOrFail({ id: actor.employeeId });
    const resolvedLocation = await this.resolveGpsAddress(dto.latitude, dto.longitude, dto.location);
    const { date: dateStr, time: nowTime } = localDateTime();

    const record = await this.attendanceRepo.findOneBy({ employeeId: emp.id, date: dateStr });
    if (!record || !record.checkIn) throw new BadRequestException('Please check in before checking out');

    const shift = await this.getEffectiveShift(emp.id, dateStr);
    const holidays = await this.getHolidaySet(dateStr, dateStr, emp.workLocation);
    const otRule = await this.getOtRuleForEmployee(emp);
    const shiftTiming: ShiftTiming = shift
      ? {
          startTime: shift.startTime,
          endTime: shift.endTime,
          graceMinutes: shift.graceMinutes,
          breakMinutes: shift.breakMinutes,
          isNightShift: shift.isNightShift,
          weeklyOffDays: shift.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
        }
      : DEFAULT_SHIFT;
    const dayType = dayTypeForDate(dateStr, shiftTiming.weeklyOffDays, holidays);
    const evalRes = evaluateShiftAttendance({
      checkIn: record.checkIn,
      checkOut: nowTime,
      shift: shiftTiming,
      dayType,
      otPolicy: otRule,
    });

    record.checkOut = nowTime;
    record.checkOutIp = meta.ip ?? null;
    record.checkOutLocation = resolvedLocation;
    record.workHours = evalRes.workHours;
    record.overtimeHours = evalRes.overtimeHours;
    record.earlyLeaveMinutes = record.isExempt ? 0 : evalRes.earlyLeaveMinutes;
    if (!record.isExempt) {
      record.status = evalRes.status;
      record.lateMinutes = evalRes.lateMinutes;
    }
    if (dto.remarks) record.remarks = [record.remarks, dto.remarks].filter(Boolean).join(' | ');

    const saved = await this.attendanceRepo.save(record);
    await this.audit.log({ action: 'attendance.web_check_out', actor, entity: 'attendance_record', entityId: saved.id, after: toPlain(saved), meta });
    return this.decorateAttendance({ ...saved, employee: emp } as AttendanceRecord);
  }

  async biometricImport(actor: AuthUser, dto: BiometricImportDto, meta: RequestMeta) {
    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];

    const empNos = [...new Set(dto.punches.map((p) => p.employeeNo.trim()))];
    const emps = empNos.length ? await this.employeeRepo.find({ where: { employeeNo: In(empNos), deletedAt: IsNull() } }) : [];
    const byNo = new Map(emps.map((e) => [e.employeeNo, e]));

    for (let i = 0; i < dto.punches.length; i++) {
      const p = dto.punches[i];
      const emp = byNo.get(p.employeeNo.trim());
      if (!emp) {
        errors.push(`Row ${i + 1}: Unknown employeeNo ${p.employeeNo}`);
        skipped++;
        continue;
      }
      const shift = await this.getEffectiveShift(emp.id, p.date);
      const holidays = await this.getHolidaySet(p.date, p.date, emp.workLocation);
      const otRule = await this.getOtRuleForEmployee(emp);
      const shiftTiming: ShiftTiming = shift
        ? {
            startTime: shift.startTime,
            endTime: shift.endTime,
            graceMinutes: shift.graceMinutes,
            breakMinutes: shift.breakMinutes,
            isNightShift: shift.isNightShift,
            weeklyOffDays: shift.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
          }
        : DEFAULT_SHIFT;
      const dayType = dayTypeForDate(p.date, shiftTiming.weeklyOffDays, holidays);
      const evalRes = evaluateShiftAttendance({
        checkIn: p.checkIn ?? null,
        checkOut: p.checkOut ?? null,
        shift: shiftTiming,
        dayType,
        otPolicy: otRule,
      });

      let record = await this.attendanceRepo.findOneBy({ employeeId: emp.id, date: p.date });
      if (!record) record = this.attendanceRepo.create({ employeeId: emp.id, date: p.date });
      record.source = AttendanceSource.BIOMETRIC;
      record.shiftId = shift?.id ?? null;
      record.checkIn = p.checkIn ?? record.checkIn;
      record.checkOut = p.checkOut ?? record.checkOut;
      record.status = evalRes.status;
      record.workHours = evalRes.workHours;
      record.overtimeHours = evalRes.overtimeHours;
      record.lateMinutes = evalRes.lateMinutes;
      record.earlyLeaveMinutes = evalRes.earlyLeaveMinutes;
      record.remarks = p.deviceId ? `Biometric device: ${p.deviceId}` : record.remarks;
      record.recordedBy = actor.id;

      await this.attendanceRepo.save(record);
      imported++;
      if (record.status === AttendanceStatus.LATE) {
        await this.checkRepeatedLateness(emp, p.date, actor);
      }
    }

    await this.audit.log({ action: 'attendance.biometric_import', actor, entity: 'attendance_record', after: { imported, skipped }, meta });
    return { imported, skipped, errors };
  }

  async createAttendance(actor: AuthUser, dto: CreateAttendanceRecordDto, meta: RequestMeta = {}) {
    const emp = await this.loadScopedEmployee(dto.employeeId, actor);
    const existing = await this.attendanceRepo.findOneBy({ employeeId: emp.id, date: dto.date });
    if (existing) throw new BadRequestException('Attendance record already exists for this date');

    const shift = dto.shiftId ? await this.shiftRepo.findOneBy({ id: dto.shiftId }) : await this.getEffectiveShift(emp.id, dto.date);
    const holidays = await this.getHolidaySet(dto.date, dto.date, emp.workLocation);
    const otRule = await this.getOtRuleForEmployee(emp);
    const shiftTiming: ShiftTiming = shift
      ? {
          startTime: shift.startTime,
          endTime: shift.endTime,
          graceMinutes: shift.graceMinutes,
          breakMinutes: shift.breakMinutes,
          isNightShift: shift.isNightShift,
          weeklyOffDays: shift.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
        }
      : DEFAULT_SHIFT;
    const dayType = dayTypeForDate(dto.date, shiftTiming.weeklyOffDays, holidays);
    const evalRes = dto.checkIn ? evaluateShiftAttendance({ checkIn: dto.checkIn, checkOut: dto.checkOut, shift: shiftTiming, dayType, otPolicy: otRule }) : null;

    const computedStatus =
      evalRes &&
      !dto.isExempt &&
      (dto.status === AttendanceStatus.PRESENT || dto.status === AttendanceStatus.LATE)
        ? evalRes.status
        : dto.status;

    const record = this.attendanceRepo.create({
      employeeId: emp.id,
      date: dto.date,
      status: computedStatus,
      source: dto.source ?? AttendanceSource.MANUAL,
      shiftId: shift?.id ?? null,
      checkIn: dto.checkIn ?? null,
      checkOut: dto.checkOut ?? null,
      workHours: dto.workHours ?? evalRes?.workHours ?? 0,
      overtimeHours: dto.overtimeHours ?? evalRes?.overtimeHours ?? 0,
      lateMinutes: dto.isExempt ? 0 : (evalRes?.lateMinutes ?? 0),
      earlyLeaveMinutes: dto.isExempt ? 0 : (evalRes?.earlyLeaveMinutes ?? 0),
      isExempt: !!dto.isExempt,
      exemptionReason: dto.exemptionReason ?? null,
      leaveRequestId: dto.leaveRequestId ?? null,
      remarks: dto.remarks ?? null,
      recordedBy: actor.id,
    });
    const saved = await this.attendanceRepo.save(record);
    await this.audit.log({ action: 'attendance.create', actor, entity: 'attendance_record', entityId: saved.id, after: toPlain(saved), meta });
    if (saved.status === AttendanceStatus.LATE && !saved.isExempt) {
      await this.checkRepeatedLateness(emp, dto.date, actor);
    }
    return this.getAttendance(saved.id, actor);
  }

  async bulkCreateAttendance(actor: AuthUser, dto: BulkAttendanceDto, meta: RequestMeta = {}) {
    const results = [];
    for (const r of dto.records) {
      const exists = await this.attendanceRepo.findOneBy({ employeeId: r.employeeId, date: r.date });
      if (exists) continue;
      results.push(await this.createAttendance(actor, r, meta));
    }
    return results;
  }

  async getAttendance(id: string, user: AuthUser) {
    const qb = this.attendanceRepo
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.employee', 'e')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('a.id = :id', { id });
    await this.scope.apply(qb as never, 'e', user);
    const rec = await qb.getOne();
    if (!rec) throw new NotFoundException('Attendance record not found');
    return this.decorateAttendance(rec);
  }

  async updateAttendance(actor: AuthUser, id: string, dto: UpdateAttendanceRecordDto, meta: RequestMeta = {}) {
    const record = await this.attendanceRepo.findOne({ where: { id }, relations: ['employee'] });
    if (!record) throw new NotFoundException('Attendance record not found');
    await this.loadScopedEmployee(record.employeeId, actor);
    const before = toPlain(record);

    const prevCheckIn = record.checkIn;
    const prevCheckOut = record.checkOut;
    const prevShiftId = record.shiftId;
    const prevExempt = record.isExempt;

    Object.assign(record, Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)));

    const timingsChanged =
      record.checkIn !== prevCheckIn ||
      record.checkOut !== prevCheckOut ||
      record.shiftId !== prevShiftId ||
      (prevExempt && !record.isExempt);

    if (timingsChanged && (record.checkIn || record.checkOut)) {
      const shift = record.shiftId
        ? await this.shiftRepo.findOneBy({ id: record.shiftId })
        : await this.getEffectiveShift(record.employeeId, record.date);
      const holidays = await this.getHolidaySet(record.date, record.date, record.employee?.workLocation);
      const otRule = record.employee ? await this.getOtRuleForEmployee(record.employee) : null;
      const shiftTiming = this.shiftToTiming(shift);
      const dayType = dayTypeForDate(record.date, shiftTiming.weeklyOffDays, holidays);
      const evalRes = evaluateShiftAttendance({
        checkIn: record.checkIn,
        checkOut: record.checkOut,
        shift: shiftTiming,
        dayType,
        otPolicy: otRule,
      });
      if (dto.workHours === undefined) record.workHours = evalRes.workHours;
      if (dto.overtimeHours === undefined) record.overtimeHours = evalRes.overtimeHours;
      if (!record.isExempt) {
        record.lateMinutes = evalRes.lateMinutes;
        record.earlyLeaveMinutes = evalRes.earlyLeaveMinutes;
        const explicitNonPunchStatus =
          dto.status !== undefined &&
          [AttendanceStatus.ON_LEAVE, AttendanceStatus.HOLIDAY, AttendanceStatus.WEEKEND, AttendanceStatus.ABSENT].includes(dto.status);
        if (!explicitNonPunchStatus) {
          record.status = evalRes.status;
        }
      }
    }

    if (record.isExempt) {
      record.lateMinutes = 0;
      record.earlyLeaveMinutes = 0;
    }
    const saved = await this.attendanceRepo.save(record);
    await this.audit.log({ action: 'attendance.update', actor, entity: 'attendance_record', entityId: saved.id, before, after: toPlain(saved), meta });
    await this.notifications.notifyEmployees([record.employeeId], {
      category: 'attendance',
      action: 'attendance.updated',
      title: 'Attendance record updated',
      message: `Your attendance for ${record.date} was updated to ${record.status} by ${actor.email}.`,
      link: '/attendance',
      actor,
      entity: 'attendance_record',
      entityId: saved.id,
    });
    return this.getAttendance(saved.id, actor);
  }

  async deleteAttendance(actor: AuthUser, id: string, meta: RequestMeta = {}) {
    const record = await this.attendanceRepo.findOneBy({ id });
    if (!record) throw new NotFoundException('Attendance record not found');
    await this.loadScopedEmployee(record.employeeId, actor);
    const before = toPlain(record);
    await this.attendanceRepo.remove(record);
    await this.audit.log({ action: 'attendance.delete', actor, entity: 'attendance_record', entityId: id, before, after: null, meta });
  }

  async listAttendance(query: ListAttendanceRecordsDto, user: AuthUser) {
    const { page = 1, limit = 50, search, employeeId, departmentId, designationId, status, date, month, fromDate, toDate } = query;
    const qb = this.attendanceRepo
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig');

    await this.scope.apply(qb as never, 'e', user);

    if (search) {
      const t = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere('(e.firstName ILIKE :t OR e.lastName ILIKE :t OR e.employeeNo ILIKE :t)', { t });
    }
    if (employeeId) qb.andWhere('a.employeeId = :employeeId', { employeeId });
    if (departmentId) qb.andWhere('e.departmentId = :departmentId', { departmentId });
    if (designationId) qb.andWhere('e.designationId = :designationId', { designationId });
    if (status) qb.andWhere('a.status = :status', { status });
    if (date) qb.andWhere('a.date = :date', { date });
    if (month) {
      const { from, to } = monthRange(month);
      qb.andWhere('a.date BETWEEN :from AND :to', { from, to });
    }
    if (fromDate) qb.andWhere('a.date >= :fromDate', { fromDate });
    if (toDate) qb.andWhere('a.date <= :toDate', { toDate });

    qb.orderBy('a.date', 'DESC').addOrderBy('e.employeeNo', 'ASC');
    const [rows, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return toPage(rows.map((r) => this.decorateAttendance(r)), total, page, limit);
  }

  async listCorrections(user: AuthUser) {
    const qb = this.corrRepo
      .createQueryBuilder('c')
      .innerJoinAndSelect('c.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd');
    await this.scope.apply(qb as never, 'e', user);
    const rows = await qb.orderBy('c.createdAt', 'DESC').getMany();
    return rows.map((r) => ({
      ...r,
      employeeNo: r.employee?.employeeNo ?? '—',
      employeeName: empName(r.employee),
      department: r.employee?.department?.name ?? null,
    }));
  }

  async createCorrection(actor: AuthUser, dto: CreateCorrectionDto, meta: RequestMeta) {
    const empId = dto.employeeId && actor.permissions.includes('attendance:write') ? dto.employeeId : actor.employeeId;
    if (!empId) throw new BadRequestException('No employee profile linked');
    const emp = await this.loadScopedEmployee(empId, actor);
    const existing = await this.attendanceRepo.findOneBy({ employeeId: emp.id, date: dto.date });

    const saved = await this.corrRepo.save(
      this.corrRepo.create({
        employeeId: emp.id,
        attendanceId: existing?.id ?? null,
        date: dto.date,
        kind: dto.kind,
        requestedStatus: dto.requestedStatus ?? AttendanceStatus.PRESENT,
        requestedCheckIn: dto.requestedCheckIn ?? null,
        requestedCheckOut: dto.requestedCheckOut ?? null,
        reason: dto.reason,
        status: ApprovalStatus.PENDING,
      }),
    );
    await this.audit.log({ action: 'attendance_correction.create', actor, entity: 'attendance_correction', entityId: saved.id, after: toPlain(saved), meta });
    await this.notifications.notifyWithPermission('attendance:approve', {
      category: 'attendance',
      action: 'attendance_correction.submitted',
      title: dto.kind === CorrectionKind.CORRECTION ? 'Attendance correction requested' : 'Late/early exemption requested',
      message: `${empName(emp)} (${emp.employeeNo}) submitted a ${dto.kind.replace('_', ' ')} request for ${dto.date}.`,
      link: '/attendance',
      actor,
      entity: 'attendance_correction',
      entityId: saved.id,
    });
    return saved;
  }

  async reviewCorrection(actor: AuthUser, id: string, dto: ReviewDecisionDto, meta: RequestMeta) {
    const corr = await this.corrRepo.findOne({ where: { id }, relations: ['employee'] });
    if (!corr) throw new NotFoundException('Correction request not found');
    if (corr.status !== ApprovalStatus.PENDING) throw new BadRequestException('Already reviewed');
    await this.loadScopedEmployee(corr.employeeId, actor);

    const before = toPlain(corr);
    corr.status = dto.status;
    corr.reviewedBy = actor.id;
    corr.reviewedAt = new Date();
    corr.reviewNote = dto.reviewNote ?? null;
    await this.corrRepo.save(corr);

    if (dto.status === ApprovalStatus.APPROVED) {
      let rec = corr.attendanceId
        ? await this.attendanceRepo.findOneBy({ id: corr.attendanceId })
        : await this.attendanceRepo.findOneBy({ employeeId: corr.employeeId, date: corr.date });
      if (!rec) {
        rec = this.attendanceRepo.create({ employeeId: corr.employeeId, date: corr.date, source: AttendanceSource.MANUAL });
      }
      const isExemption = corr.kind === CorrectionKind.OFFICIAL_DUTY || corr.kind === CorrectionKind.PERMISSION;
      rec.status = corr.requestedStatus;
      if (corr.requestedCheckIn) rec.checkIn = corr.requestedCheckIn;
      if (corr.requestedCheckOut) rec.checkOut = corr.requestedCheckOut;
      if (isExemption) {
        rec.isExempt = true;
        rec.exemptionReason = corr.kind;
        rec.lateMinutes = 0;
        rec.earlyLeaveMinutes = 0;
      } else if (rec.checkIn && rec.checkOut) {
        const shift = await this.getEffectiveShift(corr.employeeId, corr.date);
        const shiftTiming: ShiftTiming = shift
          ? {
              startTime: shift.startTime,
              endTime: shift.endTime,
              graceMinutes: shift.graceMinutes,
              breakMinutes: shift.breakMinutes,
              isNightShift: shift.isNightShift,
              weeklyOffDays: shift.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays,
            }
          : DEFAULT_SHIFT;
        const evalRes = evaluateShiftAttendance({
          checkIn: rec.checkIn,
          checkOut: rec.checkOut,
          shift: shiftTiming,
          dayType: 'weekday',
        });
        rec.workHours = evalRes.workHours;
        rec.lateMinutes = evalRes.lateMinutes;
        rec.earlyLeaveMinutes = evalRes.earlyLeaveMinutes;
      }
      rec.remarks = [rec.remarks, `${corr.kind}: ${corr.reason}`].filter(Boolean).join(' | ');
      rec.recordedBy = actor.id;
      await this.attendanceRepo.save(rec);
    }

    await this.audit.log({ action: `attendance_correction.${dto.status}`, actor, entity: 'attendance_correction', entityId: id, before, after: toPlain(corr), meta });
    await this.notifications.notifyEmployees([corr.employeeId], {
      category: 'attendance',
      action: `attendance_correction.${dto.status}`,
      title: `Attendance ${corr.kind.replace('_', ' ')} ${dto.status}`,
      message: `Your request for ${corr.date} was ${dto.status}${dto.reviewNote ? `: ${dto.reviewNote}` : '.'}`,
      link: '/attendance',
      actor,
      entity: 'attendance_correction',
      entityId: id,
    });
    return corr;
  }

  // ==================== Summary, Payroll OT Flow, Dashboard & Reports (B.4 / B.8) ====================

  async getAttendanceSummary(query: AttendanceSummaryDto, user: AuthUser) {
    const { page = 1, limit = 20, month, fromDate, toDate, departmentId, designationId, employeeId, search } = query;
    const m = monthRange(month);
    const rangeFrom = fromDate || m.from;
    const rangeTo = toDate || m.to;

    const qb = this.employeeRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('e.status IN (:...st)', { st: [EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE] })
      .andWhere('e.deletedAt IS NULL');

    await this.scope.apply(qb as never, 'e', user);
    if (departmentId) qb.andWhere('e.departmentId = :departmentId', { departmentId });
    if (designationId) qb.andWhere('e.designationId = :designationId', { designationId });
    if (employeeId) qb.andWhere('e.id = :employeeId', { employeeId });
    if (search) {
      const t = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere('(e.firstName ILIKE :t OR e.lastName ILIKE :t OR e.employeeNo ILIKE :t)', { t });
    }

    const [employees, total] = await qb.orderBy('e.employeeNo', 'ASC').skip((page - 1) * limit).take(limit).getManyAndCount();
    const empIds = employees.map((e) => e.id);

    const [attendance, otRequests, holidays, unpaidLeaves, rules] = await Promise.all([
      empIds.length ? this.attendanceRepo.find({ where: { employeeId: In(empIds), date: Between(rangeFrom, rangeTo) } }) : [],
      empIds.length
        ? this.otReqRepo.find({ where: { employeeId: In(empIds), date: Between(rangeFrom, rangeTo), status: ApprovalStatus.APPROVED } })
        : [],
      this.getHolidaySet(rangeFrom, rangeTo),
      empIds.length
        ? this.leaveRepo.find({
            where: { employeeId: In(empIds), type: LeaveType.UNPAID, status: LeaveStatus.APPROVED, fromDate: LessThanOrEqual(rangeTo), toDate: MoreThanOrEqual(rangeFrom) },
          })
        : [],
      this.otRuleRepo.find({ where: { isActive: true } }),
    ]);

    const attByEmp = new Map<string, AttendanceRecord[]>();
    for (const a of attendance) {
      attByEmp.set(a.employeeId, [...(attByEmp.get(a.employeeId) ?? []), a]);
    }
    const otByEmp = new Map<string, OvertimeRequest[]>();
    for (const o of otRequests) {
      otByEmp.set(o.employeeId, [...(otByEmp.get(o.employeeId) ?? []), o]);
    }

    const workingDays = countLeaveWorkingDays({
      fromDate: rangeFrom,
      toDate: rangeTo,
      weeklyOffDays: DEFAULT_SHIFT.weeklyOffDays,
      holidayDates: holidays,
    });

    const data = employees.map((e) => {
      const records = attByEmp.get(e.id) || [];
      const ots = otByEmp.get(e.id) || [];
      const rule = rules.find((r) => r.employmentType === e.employmentType) ?? rules.find((r) => !r.employmentType) ?? null;

      const present = records.filter((r) => r.status === AttendanceStatus.PRESENT).length;
      const absent = records.filter((r) => r.status === AttendanceStatus.ABSENT).length;
      const late = records.filter((r) => r.status === AttendanceStatus.LATE && !r.isExempt).length;
      const earlyLeaves = records.filter((r) => r.earlyLeaveMinutes > 0 && !r.isExempt).length;
      const halfDay = records.filter((r) => r.status === AttendanceStatus.HALF_DAY).length;
      const onLeave = records.filter((r) => r.status === AttendanceStatus.ON_LEAVE).length;
      const totalWorkHours = round2(records.reduce((sum, r) => sum + toNum(r.workHours), 0));
      const autoOt = round2(records.reduce((sum, r) => sum + toNum(r.overtimeHours), 0));
      const approvedOtHours = round2(ots.reduce((sum, o) => sum + toNum(o.hours), 0));
      const weightedOtHours = round2(ots.reduce((sum, o) => sum + toNum(o.hours) * toNum(o.rateMultiplier), 0));
      const totalOvertime = Math.max(autoOt, approvedOtHours);

      const threshold = rule?.lateThresholdCount ?? 3;
      const dedDays = rule && rule.lateDeductionType !== 'none' ? Math.floor(late / threshold) * toNum(rule.lateDeductionDays) : 0;
      const unpaidLeaveDays = round2(
        unpaidLeaves.filter((l) => l.employeeId === e.id).reduce((s, l) => s + toNum(l.days), 0),
      );

      return {
        id: e.id,
        employeeNo: e.employeeNo,
        name: empName(e),
        department: e.department?.name || null,
        designation: e.designation?.name || null,
        workingDays,
        present,
        absent,
        late,
        earlyLeaves,
        halfDay,
        onLeave,
        attendancePct: workingDays > 0 ? Math.round(((present + late) / workingDays) * 100) : 0,
        totalWorkHours,
        totalOvertime,
        approvedOtHours,
        weightedOtHours,
        lateDeductionType: rule?.lateDeductionType ?? 'none',
        lateDeductionDays: dedDays,
        unpaidLeaveDays,
      };
    });

    return toPage(data, total, page, limit);
  }

  async getDashboard(user: AuthUser, month?: string) {
    const m = monthRange(month);
    const qb = this.leaveRepo
      .createQueryBuilder('l')
      .innerJoinAndSelect('l.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd')
      .where('l.fromDate <= :to AND l.toDate >= :from', { from: m.from, to: m.to });
    await this.scope.apply(qb as never, 'e', user);

    const attQb = this.attendanceRepo
      .createQueryBuilder('a')
      .innerJoin('a.employee', 'e', 'e.deletedAt IS NULL')
      .where('a.date BETWEEN :from AND :to', { from: m.from, to: m.to });
    await this.scope.apply(attQb as never, 'e', user);

    const [requests, attRows, balances] = await Promise.all([
      qb.getMany(),
      attQb.getMany(),
      this.balanceRepo.find({ where: { year: Number(m.month.slice(0, 4)) } }),
    ]);

    const approved = requests.filter((r) => r.status === LeaveStatus.APPROVED);
    const pending = requests.filter((r) => r.status === LeaveStatus.PENDING);
    const presentCount = attRows.filter((a) => a.status === AttendanceStatus.PRESENT || a.status === AttendanceStatus.LATE).length;
    const lateCount = attRows.filter((a) => a.status === AttendanceStatus.LATE && !a.isExempt).length;
    const attRate = pct(presentCount, attRows.length);
    const lateRate = pct(lateCount, attRows.length);

    const kpis = [
      { key: 'requests', item: 'Leave Requests (Month)', target: '—', actual: requests.length, light: null as Light | null, label: '—' },
      { key: 'pending', item: 'Pending Leave Approvals', target: '0', actual: pending.length, light: (pending.length === 0 ? 'green' : pending.length <= 5 ? 'yellow' : 'red') as Light, label: pending.length === 0 ? 'Clear' : 'Action Needed' },
      { key: 'approvedDays', item: 'Approved Leave Days', target: '—', actual: round(approved.reduce((s, r) => s + toNum(r.days), 0), 1), unit: 'days', light: null, label: '—' },
      { key: 'attendanceRate', item: 'On-Duty Attendance Rate', target: '> 90%', actual: attRate, unit: '%', light: attRate === null ? null : (attRate >= 90 ? 'green' : attRate >= 80 ? 'yellow' : 'red'), label: attRate === null ? '—' : attRate >= 90 ? 'Achieved' : 'Attention' },
      { key: 'lateRate', item: 'Late Arrival Share', target: '< 5%', actual: lateRate, unit: '%', light: lateRate === null ? null : (lateRate <= 5 ? 'green' : lateRate <= 10 ? 'yellow' : 'red'), label: lateRate === null ? '—' : lateRate <= 5 ? 'Achieved' : 'Concern' },
    ];

    const leaveTypes = Object.keys(LEAVE_LABELS)
      .map((t) => {
        const mine = requests.filter((r) => r.type === t);
        return {
          type: t,
          label: LEAVE_LABELS[t],
          requests: mine.length,
          approved: mine.filter((r) => r.status === LeaveStatus.APPROVED).length,
          pending: mine.filter((r) => r.status === LeaveStatus.PENDING).length,
          rejected: mine.filter((r) => r.status === LeaveStatus.REJECTED).length,
          daysTaken: round(mine.filter((r) => r.status === LeaveStatus.APPROVED).reduce((s, r) => s + toNum(r.days), 0), 1),
        };
      })
      .filter((x) => x.requests > 0);

    const deptMap = new Map<string, { empIds: Set<string>; totalDays: number; pendingRequests: number }>();
    for (const r of requests) {
      const name = r.employee?.department?.name ?? 'Unassigned';
      const cur = deptMap.get(name) ?? { empIds: new Set<string>(), totalDays: 0, pendingRequests: 0 };
      cur.empIds.add(r.employeeId);
      if (r.status === LeaveStatus.APPROVED) cur.totalDays += toNum(r.days);
      if (r.status === LeaveStatus.PENDING) cur.pendingRequests += 1;
      deptMap.set(name, cur);
    }
    const departmentSummary = [...deptMap.entries()].map(([department, d]) => ({
      department,
      employees: d.empIds.size,
      totalDays: round(d.totalDays, 1),
      pendingRequests: d.pendingRequests,
    }));

    const balSummary = Object.keys(LEAVE_LABELS)
      .map((t) => {
        const mine = balances.filter((b) => b.type === t);
        if (!mine.length) return null;
        const totalEntitled = round(mine.reduce((s, b) => s + toNum(b.entitled), 0), 1);
        const totalTaken = round(mine.reduce((s, b) => s + toNum(b.taken), 0), 1);
        const totalBalance = round(mine.reduce((s, b) => s + toNum(b.balance), 0), 1);
        return { type: t, label: LEAVE_LABELS[t], totalEntitled, totalTaken, totalBalance, avgBalance: round(totalBalance / mine.length, 1) };
      })
      .filter(Boolean);

    return { month: m.month, kpis, leaveTypes, departmentSummary, balances: balSummary };
  }

  // ==================== Reports & Exports (B.8) ====================

  private async buildReportSpec(user: AuthUser, rawFilter: ReportFilterDto) {
    const canOrgAccess =
      user.scope !== DataScope.OWN &&
      user.permissions.some((p) => ['attendance:read', 'attendance:export', 'leave:read', 'leave:export'].includes(p));

    if (!canOrgAccess && !user.employeeId) {
      throw new ForbiddenException('You do not have permission to view attendance or leave reports');
    }

    const f: ReportFilterDto = canOrgAccess
      ? rawFilter
      : {
          ...rawFilter,
          departmentId: undefined,
          designationId: undefined,
          employeeId: user.employeeId!,
        };

    if (!canOrgAccess && rawFilter.employeeId && rawFilter.employeeId !== user.employeeId) {
      throw new ForbiddenException('Employees can only access or export their own attendance and leave reports');
    }

    const report = f.report || 'daily';
    const month = f.month || (f.date ? f.date.slice(0, 7) : f.fromDate ? f.fromDate.slice(0, 7) : today().slice(0, 7));
    const m = monthRange(month);
    let fromDate: string;
    let toDate: string;
    if (f.fromDate || f.toDate) {
      fromDate = f.fromDate || f.toDate!;
      toDate = f.toDate || f.fromDate!;
    } else if (f.date) {
      fromDate = f.date;
      toDate = f.date;
    } else if (f.month) {
      fromDate = m.from;
      toDate = m.to;
    } else if (report === 'daily') {
      fromDate = today();
      toDate = today();
    } else {
      fromDate = m.from;
      toDate = m.to;
    }
    if (fromDate > toDate) {
      throw new BadRequestException('From Date cannot be after To Date');
    }

    if (report === 'monthly') {
      const res = await this.getAttendanceSummary(
        { page: 1, limit: 1000, month, fromDate, toDate, departmentId: f.departmentId, designationId: f.designationId, employeeId: f.employeeId },
        user,
      );
      const periodLabel = f.fromDate || f.toDate || f.date ? `${fromDate} to ${toDate}` : month;
      return {
        title: `Attendance & Payroll Summary (${periodLabel})`,
        headers: ['Employee ID', 'Name', 'Department', 'Work Days', 'Present', 'Absent', 'Late', 'Early', 'Leave', 'Work Hrs', 'OT Hrs', 'Payable OT', 'Late Ded (d)', 'Unpaid Leave'],
        widths: [13, 22, 18, 10, 9, 9, 8, 8, 8, 10, 10, 11, 12, 12],
        rows: res.data.map((r) => [
          r.employeeNo, r.name, r.department ?? '', formatDays(r.workingDays), r.present, r.absent, formatLateEarly(r.late), formatLateEarly(r.earlyLeaves),
          r.onLeave, formatWorkHours(r.totalWorkHours), r.totalOvertime, r.weightedOtHours, r.lateDeductionDays, r.unpaidLeaveDays,
        ]),
      };
    }

    if (report === 'leave_balance') {
      const year = Number(month.slice(0, 4));
      const qb = this.balanceRepo
        .createQueryBuilder('b')
        .innerJoinAndSelect('b.employee', 'e', 'e.deletedAt IS NULL')
        .leftJoinAndSelect('e.department', 'd')
        .leftJoinAndSelect('e.designation', 'desig')
        .where('b.year = :year', { year });
      await this.scope.apply(qb as never, 'e', user);
      if (f.departmentId) qb.andWhere('e.departmentId = :did', { did: f.departmentId });
      if (f.designationId) qb.andWhere('e.designationId = :gid', { gid: f.designationId });
      if (f.employeeId) qb.andWhere('e.id = :eid', { eid: f.employeeId });
      const rows = await qb.orderBy('e.employeeNo', 'ASC').addOrderBy('b.type', 'ASC').getMany();
      return {
        title: `Leave Balance Report (${year})`,
        headers: ['Employee ID', 'Name', 'Department', 'Leave Type', 'Entitled', 'Carried Fwd', 'Taken', 'Available'],
        widths: [14, 22, 18, 20, 12, 12, 12, 12],
        rows: rows.map((b) => [b.employee?.employeeNo ?? '', empName(b.employee), b.employee?.department?.name ?? '', LEAVE_LABELS[b.type] ?? b.type, formatDays(b.entitled), formatDays(b.carriedForward), formatDays(b.taken), formatDays(b.balance)]),
      };
    }

    if (report === 'leave_history') {
      const res = await this.listLeaveRequests(
        { page: 1, limit: 2000, departmentId: f.departmentId, designationId: f.designationId, employeeId: f.employeeId, fromDate, toDate },
        user,
      );
      return {
        title: `Leave History Report (${fromDate} to ${toDate})`,
        headers: ['Employee ID', 'Name', 'Department', 'Type', 'From', 'To', 'Days', 'Half Day', 'Status', 'Level', 'Reason'],
        widths: [13, 20, 16, 16, 12, 12, 8, 9, 11, 8, 24],
        rows: res.data.map((r) => [
          r.employeeNo, r.employeeName, r.department ?? '', r.typeLabel, r.fromDate, r.toDate, formatDays(r.days), r.isHalfDay ? 'Yes' : 'No', r.status, `${r.approvalLevel}/${r.requiredLevels}`, r.reason ?? '',
        ]),
      };
    }

    if (report === 'overtime') {
      const qb = this.otReqRepo
        .createQueryBuilder('ot')
        .innerJoinAndSelect('ot.employee', 'e', 'e.deletedAt IS NULL')
        .leftJoinAndSelect('e.department', 'd')
        .where('ot.date BETWEEN :from AND :to', { from: fromDate, to: toDate });
      await this.scope.apply(qb as never, 'e', user);
      if (f.departmentId) qb.andWhere('e.departmentId = :did', { did: f.departmentId });
      if (f.designationId) qb.andWhere('e.designationId = :gid', { gid: f.designationId });
      if (f.employeeId) qb.andWhere('e.id = :eid', { eid: f.employeeId });
      const rows = await qb.orderBy('ot.date', 'DESC').getMany();
      return {
        title: `Overtime Report (${fromDate} to ${toDate})`,
        headers: ['Date', 'Employee ID', 'Name', 'Department', 'Day Type', 'Hours', 'Rate', 'Payable Hrs', 'Status', 'Reason'],
        widths: [12, 13, 20, 16, 11, 9, 8, 11, 11, 24],
        rows: rows.map((r) => [
          r.date, r.employee?.employeeNo ?? '', empName(r.employee), r.employee?.department?.name ?? '', r.dayType, r.hours, `${r.rateMultiplier}x`, round2(toNum(r.hours) * toNum(r.rateMultiplier)), r.status, r.reason ?? '',
        ]),
      };
    }

    if (report === 'shift_roster') {
      const qb = this.shiftAssignRepo
        .createQueryBuilder('sa')
        .leftJoinAndSelect('sa.shift', 's')
        .innerJoinAndSelect('sa.employee', 'e', 'e.deletedAt IS NULL')
        .leftJoinAndSelect('e.department', 'd');
      await this.scope.apply(qb as never, 'e', user);
      if (f.departmentId) qb.andWhere('e.departmentId = :did', { did: f.departmentId });
      if (f.designationId) qb.andWhere('e.designationId = :gid', { gid: f.designationId });
      if (f.employeeId) qb.andWhere('e.id = :eid', { eid: f.employeeId });
      const rows = await qb.orderBy('e.employeeNo', 'ASC').getMany();
      return {
        title: 'Shift Roster Report',
        headers: ['Employee ID', 'Name', 'Department', 'Shift Code', 'Shift Name', 'Timing', 'Grace (m)', 'Effective From', 'Effective To'],
        widths: [13, 20, 16, 11, 20, 14, 10, 13, 13],
        rows: rows.map((r) => [
          r.employee?.employeeNo ?? '', empName(r.employee), r.employee?.department?.name ?? '', r.shift?.code ?? '', r.shift?.name ?? '',
          r.shift ? `${r.shift.startTime}-${r.shift.endTime}` : '', r.shift?.graceMinutes ?? 0, r.effectiveFrom, r.effectiveTo ?? 'Ongoing',
        ]),
      };
    }

    // daily, late_early, absent
    const qb = this.attendanceRepo
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.employee', 'e', 'e.deletedAt IS NULL')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'desig')
      .where('a.date BETWEEN :from AND :to', { from: fromDate, to: toDate });
    await this.scope.apply(qb as never, 'e', user);
    if (f.departmentId) qb.andWhere('e.departmentId = :did', { did: f.departmentId });
    if (f.designationId) qb.andWhere('e.designationId = :gid', { gid: f.designationId });
    if (f.employeeId) qb.andWhere('e.id = :eid', { eid: f.employeeId });
    if (report === 'late_early') qb.andWhere('(a.lateMinutes > 0 OR a.earlyLeaveMinutes > 0 OR a.status = :lt)', { lt: AttendanceStatus.LATE });
    if (report === 'absent') qb.andWhere('a.status = :ab', { ab: AttendanceStatus.ABSENT });
    const rows = await qb.orderBy('a.date', 'DESC').addOrderBy('e.employeeNo', 'ASC').take(5000).getMany();

    const titleMap: Record<string, string> = {
      daily: `Daily Attendance Report (${fromDate}${fromDate !== toDate ? ` to ${toDate}` : ''})`,
      late_early: `Late & Early Departure Report (${fromDate} to ${toDate})`,
      absent: `Absent Employees Report (${fromDate} to ${toDate})`,
    };
    return {
      title: titleMap[report] ?? 'Attendance Report',
      headers: [
        'Date', 'Employee ID', 'Name', 'Department', 'Source', 'Status',
        'Check In', 'Check Out', 'Check-In Location', 'Check-Out Location',
        'Work Hrs', 'Late', 'Early', 'OT Hrs', 'Exempt',
      ],
      widths: [11, 12, 18, 14, 9, 10, 9, 9, 22, 22, 8, 8, 8, 7, 7],
      rows: rows.map((r) => [
        r.date, r.employee?.employeeNo ?? '', empName(r.employee), r.employee?.department?.name ?? '', r.source, r.status,
        r.checkIn ?? '', r.checkOut ?? '',
        this.extractMainAddress(r.checkInLocation, 36),
        this.extractMainAddress(r.checkOutLocation, 36),
        formatWorkHours(r.workHours), formatLateEarly(r.lateMinutes), formatLateEarly(r.earlyLeaveMinutes), r.overtimeHours, r.isExempt ? 'Yes' : 'No',
      ]),
    };
  }

  async getReport(user: AuthUser, filter: ReportFilterDto) {
    return this.buildReportSpec(user, filter);
  }

  async exportReport(user: AuthUser, filter: ReportFilterDto, meta: RequestMeta) {
    const spec = await this.buildReportSpec(user, filter);
    const fmt = filter.format ?? 'xlsx';
    await this.audit.log({ action: `report.${filter.report ?? 'daily'}.${fmt}`, actor: user, entity: 'leave_attendance', meta });

    if (fmt === 'pdf') {
      const buf = buildPdfReport({
        title: spec.title,
        subtitle: `Generated by ${user.email}`,
        headers: spec.headers,
        widths: spec.widths,
        rows: spec.rows,
      });
      return { buf, type: 'application/pdf', filename: `${filter.report ?? 'attendance'}-report.pdf` };
    }

    const buf = await buildWorkbook({
      sheetName: (filter.report ?? 'Report').toUpperCase().slice(0, 31),
      title: spec.title,
      headerRow: 3,
      headers: spec.headers,
      widths: spec.widths,
      rows: spec.rows,
    });
    return { buf, type: XLSX_TYPE, filename: `${filter.report ?? 'attendance'}-report.xlsx` };
  }

  // ==================== Private Balance & Leave-to-Attendance Helpers ====================

  private async checkBalance(employeeId: string, type: LeaveType, year: string, days: number, allowNegative: boolean) {
    const y = parseInt(year, 10);
    const balance = await this.balanceRepo.findOneBy({ employeeId, year: y, type });
    if (!balance) {
      if (allowNegative) return;
      throw new BadRequestException(
        `No leave balance configured for ${LEAVE_LABELS[type] ?? type} in ${year}. Please configure its Leave Policy or run Provision Yearly Leave Balances.`,
      );
    }
    if (!allowNegative && toNum(balance.balance) < days) {
      throw new BadRequestException(`Insufficient ${LEAVE_LABELS[type] ?? type} balance (available: ${balance.balance}, requested: ${days})`);
    }
  }

  private async updateBalanceOnApproval(m: EntityManager, employeeId: string, type: LeaveType, year: string, days: number) {
    const y = parseInt(year, 10);
    let balance = await m.findOneBy(LeaveBalance, { employeeId, year: y, type });
    if (!balance) {
      balance = m.create(LeaveBalance, { employeeId, year: y, type, entitled: 0, carriedForward: 0, taken: days, balance: -days });
    } else {
      balance.taken = round2(toNum(balance.taken) + days);
      balance.balance = round2(toNum(balance.entitled) + toNum(balance.carriedForward) - toNum(balance.taken));
    }
    await m.save(LeaveBalance, balance);
  }

  private async reverseBalanceOnCancel(m: EntityManager, employeeId: string, type: LeaveType, year: string, days: number) {
    const y = parseInt(year, 10);
    const balance = await m.findOneBy(LeaveBalance, { employeeId, year: y, type });
    if (balance) {
      balance.taken = Math.max(0, round2(toNum(balance.taken) - days));
      balance.balance = round2(toNum(balance.entitled) + toNum(balance.carriedForward) - toNum(balance.taken));
      await m.save(LeaveBalance, balance);
    }
  }

  private async createAttendanceForLeave(m: EntityManager, leave: LeaveRequest) {
    const startStr = leave.approvedFromDate ?? leave.fromDate;
    const endStr = leave.approvedToDate ?? leave.toDate;
    const shift = await this.getEffectiveShift(leave.employeeId, startStr);
    const weeklyOff = shift?.weeklyOffDays ?? DEFAULT_SHIFT.weeklyOffDays;
    const holidays = await this.getHolidaySet(startStr, endStr, leave.employee?.workLocation);

    let remaining = round2(toNum(leave.days));
    const start = new Date(`${startStr}T00:00:00Z`);
    const end = new Date(`${endStr}T00:00:00Z`);
    for (let d = new Date(start); d <= end && remaining > 0; d.setUTCDate(d.getUTCDate() + 1)) {
      const dateStr = d.toISOString().slice(0, 10);
      if (dayTypeForDate(dateStr, weeklyOff, holidays) !== 'weekday') continue;
      const isHalf = leave.isHalfDay || remaining === 0.5;
      remaining = round2(remaining - (isHalf ? 0.5 : 1));
      const existing = await m.findOneBy(AttendanceRecord, { employeeId: leave.employeeId, date: dateStr });
      if (!existing) {
        const rec = m.create(AttendanceRecord, {
          employeeId: leave.employeeId,
          date: dateStr,
          status: isHalf ? AttendanceStatus.HALF_DAY : AttendanceStatus.ON_LEAVE,
          source: AttendanceSource.MANUAL,
          leaveRequestId: leave.id,
          recordedBy: leave.approvedBy,
          remarks: `Approved ${LEAVE_LABELS[leave.type] ?? leave.type}`,
        });
        await m.save(AttendanceRecord, rec);
      }
    }
  }
}
