import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Page, toPage } from '../../common/dto/pagination.dto';
import { EmploymentType } from '../../common/enums';
import {
  ACTIVE_PROBATION, ExitCategory, ProbationDecision, ProbationStatus, addDays, addMonths, localDateTime, monthRange, probationEnd, today, daysBetween, inRange,
} from '../../common/hr';
import { AuthUser, RequestMeta } from '../../common/types';
import { XLSX_TYPE, buildWorkbook } from '../../common/xlsx';
import { AuditService } from '../audit/audit.service';
import { EmployeeScopeService } from '../employees/employee-scope.service';
import { Employee, EmployeeChange } from '../employees/employee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../organisation/settings.service';
import { SeparationsService } from '../separation/separation.service';
import { DecisionDto, EvaluationDto, ListProbationDto, UpdateProbationDto } from './probation.dto';
import { EVAL_AREAS, ProbationEvaluation, ProbationExtension, ProbationRecord } from './probation.entity';
import { DISPLAY_LABEL, ProbLite, buildProbationDashboard, displayStatus, evaluationState } from './probation.util';
import { monthsBetween } from '../separation/separation.util';

const FINAL_LABEL: Record<string, string> = { pending: 'Pending', permanent: 'Permanent', extended: 'Extended', terminated: 'Terminated', resigned: 'Resigned' };
const nameOf = (e: { firstName: string; lastName?: string | null }) => `${e.firstName} ${e.lastName ?? ''}`.trim();
const dayOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

@Injectable()
export class ProbationService implements OnModuleInit {
  private readonly logger = new Logger(ProbationService.name);

  constructor(
    @InjectRepository(ProbationRecord) private readonly repo: Repository<ProbationRecord>,
    @InjectRepository(ProbationEvaluation) private readonly evals: Repository<ProbationEvaluation>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    private readonly dataSource: DataSource,
    private readonly scope: EmployeeScopeService,
    private readonly settings: SettingsService,
    private readonly separations: SeparationsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------ event hooks
  @OnEvent('employee.created')
  async onEmployeeCreated(p: { employeeId: string }) {
    await this.ensureRecord(p.employeeId);
  }
  @OnEvent('employee.updated')
  async onEmployeeUpdated(p: { employeeId: string }) {
    await this.ensureRecord(p.employeeId);
  }

  /** Someone on probation resigned or was dismissed: the probation episode ends with them. */
  @OnEvent('separation.created')
  async onSeparationCreated(p: { employeeId: string; category: ExitCategory; resignationDate: string }) {
    const rec = await this.repo.findOne({ where: { employeeId: p.employeeId } });
    if (!rec || !ACTIVE_PROBATION.includes(rec.status)) return;
    const resigned = p.category === ExitCategory.VOLUNTARY;
    await this.repo.update(rec.id, {
      status: resigned ? ProbationStatus.RESIGNED : ProbationStatus.TERMINATED,
      finalDecision: resigned ? 'resigned' : 'terminated',
      closedOn: p.resignationDate,
    });
  }

  /** The resignation was withdrawn or rejected: probation carries on. */
  @OnEvent('separation.withdrawn')
  async onSeparationWithdrawn(p: { employeeId: string; resignationDate: string }) {
    const rec = await this.repo.findOne({ where: { employeeId: p.employeeId } });
    if (!rec || ![ProbationStatus.RESIGNED, ProbationStatus.TERMINATED].includes(rec.status) || rec.closedOn !== p.resignationDate) return;
    const extended = rec.extensions.length > 0;
    await this.repo.update(rec.id, {
      status: extended ? ProbationStatus.EXTENDED : ProbationStatus.UNDER_PROBATION,
      finalDecision: extended ? 'extended' : 'pending',
      closedOn: null,
    });
  }

  onModuleInit() {
    // Run asynchronously after boot so startup is never blocked
    setTimeout(() => {
      void this.runScheduledAutoConfirm();
    }, 3000);
  }

  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async runScheduledAutoConfirm() {
    try {
      const res = await this.autoConfirmDueProbations();
      if (res.backfilledDates || res.created || res.confirmed) {
        this.logger.log(
          `Probation auto-check: backfilledDates=${res.backfilledDates}, created=${res.created}, confirmed=${res.confirmed}`,
        );
      }
    } catch (e) {
      this.logger.warn(`Probation auto-confirm failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Auto-sets missing 6-month probation_end_date from joining_date and auto-confirms
   * any active probation record whose end date has been reached.
   */
  async autoConfirmDueProbations(onDate: string = localDateTime().date): Promise<{
    backfilledDates: number;
    created: number;
    confirmed: number;
  }> {
    const defMonths = Number((await this.settings.all())['probation.defaultMonths'] ?? 6) || 6;

    // 1. Backfill missing probation_end_date for existing active (non-deleted) employees
    const missingDates = await this.employees.find({
      where: { probationEndDate: IsNull(), deletedAt: IsNull() },
      select: { id: true, joiningDate: true, employmentType: true },
    });
    let backfilledDates = 0;
    for (const emp of missingDates) {
      if (!emp.joiningDate) continue;
      const computedEnd = probationEnd(emp.joiningDate, defMonths);
      await this.employees.update(emp.id, { probationEndDate: computedEnd });
      backfilledDates++;
    }

    // 2. Ensure every probation employee (not deleted) has a ProbationRecord
    const probEmps = await this.employees.find({
      where: { employmentType: EmploymentType.PROBATION, deletedAt: IsNull() },
      select: { id: true },
    });
    let created = 0;
    for (const e of probEmps) {
      if (await this.ensureRecord(e.id, false)) created++;
    }

    // 3. Auto-confirm active probation records whose end date is today or past
    const dueRecords = await this.repo
      .createQueryBuilder('p')
      .innerJoinAndSelect('p.employee', 'e', 'e.deletedAt IS NULL')
      .where('p.status IN (:...sts)', { sts: ACTIVE_PROBATION })
      .andWhere('p.endDate <= :onDate', { onDate })
      .getMany();

    let confirmed = 0;
    for (const rec of dueRecords) {
      const done = await this.autoConfirmOne(rec, onDate);
      if (done) confirmed++;
    }

    return { backfilledDates, created, confirmed };
  }

  private async autoConfirmOne(rec: ProbationRecord, onDate: string): Promise<boolean> {
    if (!ACTIVE_PROBATION.includes(rec.status) || rec.endDate > onDate) return false;
    const emp = rec.employee;
    if (!emp || emp.deletedAt) return false;

    const confirmDate = rec.endDate;
    const autoNote = `Auto-confirmed after completing ${rec.probationMonths}-month probation period`;
    const remarks = rec.remarks?.includes('Auto-confirmed') ? rec.remarks : [rec.remarks, autoNote].filter(Boolean).join(' | ');

    await this.dataSource.transaction(async (m) => {
      await m.update(ProbationRecord, rec.id, {
        status: ProbationStatus.CONFIRMED,
        confirmationDate: confirmDate,
        closedOn: onDate,
        finalDecision: 'permanent',
        remarks,
      });
      await m.update(Employee, emp.id, {
        employmentType: EmploymentType.PERMANENT,
        confirmationDate: emp.confirmationDate ?? confirmDate,
        probationEndDate: emp.probationEndDate ?? rec.endDate,
      });
      await m.insert(EmployeeChange, [
        {
          employeeId: emp.id,
          field: 'employmentType',
          oldValue: emp.employmentType,
          newValue: EmploymentType.PERMANENT,
          changedBy: null,
          changedByEmail: 'system@auto-confirm',
        },
        {
          employeeId: emp.id,
          field: 'confirmationDate',
          oldValue: emp.confirmationDate,
          newValue: emp.confirmationDate ?? confirmDate,
          changedBy: null,
          changedByEmail: 'system@auto-confirm',
        },
      ]);
    });

    await this.notifications.notifyEmployees([emp.id], {
      category: 'probation',
      action: 'probation.confirm',
      title: 'Probation auto-confirmed',
      message: `Congratulations! You have completed your ${rec.probationMonths}-month probation period and have been automatically confirmed as Permanent effective ${confirmDate}.`,
      link: `/employees/${emp.id}`,
      entity: 'probation',
      entityId: rec.id,
    });
    return true;
  }

  async ensureRecord(employeeId: string, allowAutoConfirm = true): Promise<boolean> {
    const emp = await this.employees.findOne({ where: { id: employeeId, deletedAt: IsNull() } });
    if (!emp) return false;
    const defMonths = Number((await this.settings.all())['probation.defaultMonths'] ?? 6) || 6;

    // Ensure employee always has probationEndDate set to 6 months after joiningDate
    const computedEnd = emp.joiningDate ? probationEnd(emp.joiningDate, defMonths) : null;
    if (computedEnd && !emp.probationEndDate) {
      emp.probationEndDate = computedEnd;
      await this.employees.update(emp.id, { probationEndDate: computedEnd });
    }

    if (emp.employmentType !== EmploymentType.PROBATION) return false;

    let rec = await this.repo.findOne({ where: { employeeId }, relations: { employee: true } });
    let created = false;
    if (!rec) {
      const end = emp.probationEndDate && emp.probationEndDate >= emp.joiningDate ? emp.probationEndDate : probationEnd(emp.joiningDate, defMonths);
      const months = emp.probationEndDate ? Math.min(24, Math.max(1, monthsBetween(emp.joiningDate, addDays(end, 1)))) : defMonths;
      const saved = await this.repo.save(
        this.repo.create({ employeeId, startDate: emp.joiningDate, probationMonths: months, originalEndDate: end, endDate: end }),
      );
      rec = { ...saved, employee: emp } as ProbationRecord;
      created = true;
    } else if (rec.startDate !== emp.joiningDate && ACTIVE_PROBATION.includes(rec.status) && rec.extensions.length === 0) {
      // Joining date changed on an unextended active probation record -> sync dates
      const end = emp.probationEndDate && emp.probationEndDate >= emp.joiningDate ? emp.probationEndDate : probationEnd(emp.joiningDate, defMonths);
      await this.repo.update(rec.id, { startDate: emp.joiningDate, originalEndDate: end, endDate: end });
      rec.startDate = emp.joiningDate;
      rec.originalEndDate = end;
      rec.endDate = end;
      rec.employee = emp;
    }

    if (allowAutoConfirm && rec && ACTIVE_PROBATION.includes(rec.status) && rec.endDate <= localDateTime().date) {
      await this.autoConfirmOne(rec, localDateTime().date);
    }
    return created;
  }

  /** Backfill missing probation end dates, create missing records, and auto-confirm due probations. */
  async sync(actor: AuthUser, meta: RequestMeta) {
    const result = await this.autoConfirmDueProbations();
    await this.audit.log({ action: 'probation.sync', actor, entity: 'probation', after: result, meta });
    return result;
  }

  // ------------------------------------------------------------------ reads
  private baseQb() {
    return this.repo
      .createQueryBuilder('p')
      .innerJoinAndSelect('p.employee', 'e')
      .leftJoinAndSelect('e.department', 'd')
      .leftJoinAndSelect('e.designation', 'g')
      .leftJoinAndSelect('e.manager', 'm')
      .leftJoinAndSelect('e.business', 'b')
      .leftJoinAndSelect('e.unit', 'u');
  }

  private async scoped(user: AuthUser) {
    const qb = this.baseQb();
    await this.scope.apply(qb as never, 'e', user);
    return qb;
  }

  private row(r: ProbationRecord, lead: number, on = today()) {
    const e = r.employee;
    const state = evaluationState({ status: r.status, endDate: r.endDate, evaluationReceivedAt: dayOf(r.evaluationReceivedAt) }, on, lead);
    const display = displayStatus(r.status, state);
    const lastExt = r.extensions[r.extensions.length - 1];
    return {
      id: r.id,
      employeeId: r.employeeId,
      employeeNo: e.employeeNo,
      name: nameOf(e),
      business: e.business?.code ?? null,
      unit: e.unit?.name ?? null,
      department: e.department?.name ?? null,
      designation: e.designation?.name ?? null,
      managerId: e.managerId,
      manager: e.manager ? nameOf(e.manager) : null,
      joiningDate: r.startDate,
      probationMonths: r.probationMonths,
      probationPeriod: `${r.probationMonths} Month${r.probationMonths > 1 ? 's' : ''}`,
      originalEndDate: r.originalEndDate,
      endDate: r.endDate,
      daysToEnd: ACTIVE_PROBATION.includes(r.status) ? daysBetween(on, r.endDate) : null,
      evaluationReceived: r.evaluationReceivedAt ? 'Yes' : 'Pending',
      evaluationReceivedAt: r.evaluationReceivedAt,
      evaluationState: state,
      status: r.status,
      displayStatus: display,
      confirmationStatus: DISPLAY_LABEL[display],
      confirmationDate: r.confirmationDate,
      extensions: r.extensions,
      extensionPeriod: lastExt ? `${r.extensions.reduce((n, x) => n + x.months, 0)} Months` : null,
      extensionReason: lastExt?.reason ?? null,
      finalDecision: r.finalDecision,
      finalDecisionLabel: FINAL_LABEL[r.finalDecision],
      closedOn: r.closedOn,
      remarks: r.remarks,
    };
  }

  async list(q: ListProbationDto, user: AuthUser): Promise<Page<unknown>> {
    const lead = (await this.settings.all())['probation.evaluationLeadDays'];
    const qb = await this.scoped(user);
    if (q.departmentId) qb.andWhere('e.departmentId = :dep', { dep: q.departmentId });
    if (q.businessId) qb.andWhere('e.businessId = :biz', { biz: q.businessId });
    if (q.dueMonth) {
      const m = monthRange(q.dueMonth);
      qb.andWhere('p.endDate BETWEEN :from AND :to', { from: m.from, to: m.to });
    }
    if (q.search) {
      const term = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere('(e.firstName ILIKE :t OR e.lastName ILIKE :t OR e.employeeNo ILIKE :t)', { t: term });
    }
    const all = (await qb.orderBy('p.endDate', 'ASC').addOrderBy('e.employeeNo', 'ASC').getMany()).map((r) => this.row(r, lead));
    const rows = q.status ? all.filter((r) => r.displayStatus === q.status || (q.status === 'under_probation' && r.status === 'under_probation')) : all;
    return toPage(rows.slice((q.page - 1) * q.limit, q.page * q.limit), rows.length, q.page, q.limit);
  }

  private async loadScoped(id: string, user: AuthUser) {
    const qb = await this.scoped(user);
    const r = await qb.andWhere('p.id = :id', { id }).getOne();
    if (!r) throw new NotFoundException('Probation record not found');
    return r;
  }

  async get(id: string, user: AuthUser) {
    const lead = (await this.settings.all())['probation.evaluationLeadDays'];
    const r = await this.loadScoped(id, user);
    const evaluations = await this.evals.find({ where: { probationId: id }, order: { createdAt: 'DESC' } });
    return { ...this.row(r, lead), evaluations };
  }

  async byEmployee(employeeId: string, user: AuthUser) {
    const qb = await this.scoped(user);
    const r = await qb.andWhere('p.employeeId = :eid', { eid: employeeId }).getOne();
    if (!r) throw new NotFoundException('No probation record for this employee');
    return this.get(r.id, user);
  }

  async dashboard(month: string | undefined, user: AuthUser) {
    const s = await this.settings.all();
    const qb = await this.scoped(user);
    const rows = await qb.getMany();
    const lite: ProbLite[] = rows.map((r) => ({
      id: r.id, employeeId: r.employeeId, employeeNo: r.employee.employeeNo, name: nameOf(r.employee), department: r.employee.department?.name ?? 'Unassigned',
      designation: r.employee.designation?.name ?? '—', manager: r.employee.manager ? nameOf(r.employee.manager) : 'Unassigned', startDate: r.startDate, endDate: r.endDate,
      status: r.status, evaluationReceivedAt: dayOf(r.evaluationReceivedAt), extensions: r.extensions, closedOn: r.closedOn,
    }));
    return buildProbationDashboard(lite, monthRange(month), today(), s);
  }

  // ----------------------------------------------------------------- writes
  async update(id: string, dto: UpdateProbationDto, actor: AuthUser, meta: RequestMeta) {
    const r = await this.loadScoped(id, actor);
    const patch: Partial<ProbationRecord> = {};
    if (dto.remarks !== undefined) patch.remarks = dto.remarks || null;
    if (dto.probationMonths !== undefined && dto.probationMonths !== r.probationMonths) {
      if (!ACTIVE_PROBATION.includes(r.status) || r.extensions.length) throw new BadRequestException('The probation period can only be changed while probation is active and has not been extended');
      patch.probationMonths = dto.probationMonths;
      patch.originalEndDate = probationEnd(r.startDate, dto.probationMonths);
      patch.endDate = patch.originalEndDate;
      await this.employees.update(r.employeeId, { probationEndDate: patch.endDate });
    }
    await this.repo.update(id, patch);
    await this.audit.log({ action: 'probation.update', actor, entity: 'probation', entityId: id, after: { ...dto }, meta });
    return this.get(id, actor);
  }

  async evaluate(id: string, dto: EvaluationDto, actor: AuthUser, meta: RequestMeta) {
    const r = await this.loadScoped(id, actor);
    if (!ACTIVE_PROBATION.includes(r.status)) throw new BadRequestException('This probation has already ended');
    const isHr = actor.permissions.includes('probation:write');
    if (!isHr && (!actor.employeeId || r.employee.managerId !== actor.employeeId)) {
      throw new ForbiddenException({ message: 'Only the reporting manager or HR can submit this evaluation', code: 'NOT_MANAGER' });
    }
    const unknown = Object.keys(dto.ratings).filter((k) => !(EVAL_AREAS as readonly string[]).includes(k));
    const missing = EVAL_AREAS.filter((a) => !(a in dto.ratings));
    if (unknown.length || missing.length) {
      throw new BadRequestException({ message: [...(missing.length ? [`Missing ratings: ${missing.join(', ')}`] : []), ...(unknown.length ? [`Unknown areas: ${unknown.join(', ')}`] : [])], code: 'INVALID_EVALUATION' });
    }
    const ratings = {} as ProbationEvaluation['ratings'];
    for (const a of EVAL_AREAS) {
      const v = dto.ratings[a];
      if (!v || !Number.isInteger(v.rating) || v.rating < 1 || v.rating > 5) throw new BadRequestException({ message: [`${a} must be rated 1 to 5`], code: 'INVALID_EVALUATION' });
      if (v.comment !== undefined && (typeof v.comment !== 'string' || v.comment.length > 1000)) throw new BadRequestException({ message: [`${a} comment is too long`], code: 'INVALID_EVALUATION' });
      ratings[a] = { rating: v.rating, ...(v.comment ? { comment: v.comment } : {}) };
    }
    const saved = await this.evals.save(this.evals.create({ probationId: id, evaluatorUserId: actor.id, evaluatorEmail: actor.email, ratings, recommendation: dto.recommendation }));
    await this.repo.update(id, { evaluationReceivedAt: new Date() });
    await this.audit.log({ action: 'probation.evaluate', actor, entity: 'probation', entityId: id, after: { recommendation: dto.recommendation, evaluationId: saved.id }, meta });
    await this.notifications.notifyWithPermission('probation:write', {
      category: 'probation',
      action: 'probation.evaluate',
      title: 'Probation evaluation submitted',
      message: `${actor.email} submitted a probation evaluation for ${nameOf(r.employee)} (${r.employee.employeeNo}): ${dto.recommendation}.`,
      link: '/probation',
      actor,
      entity: 'probation',
      entityId: id,
    });
    return this.get(id, actor);
  }

  async decide(id: string, dto: DecisionDto, actor: AuthUser, meta: RequestMeta) {
    const r = await this.loadScoped(id, actor);
    if (!ACTIVE_PROBATION.includes(r.status)) throw new BadRequestException('This probation has already ended');
    const date = dto.date ?? today();
    if (date < r.startDate) throw new BadRequestException('The decision date cannot be before the joining date');
    // Check what the decision itself needs before asking for the evaluation.
    if (dto.decision === ProbationDecision.EXTEND) {
      if (!dto.extensionMonths) throw new BadRequestException('extensionMonths is required to extend probation');
      if (!dto.reason) throw new BadRequestException('A reason is required to extend probation');
    }
    if (dto.decision === ProbationDecision.TERMINATE && dto.lastWorkingDate && dto.lastWorkingDate < date) {
      throw new BadRequestException('Last working date cannot be before the decision date');
    }
    if (!r.evaluationReceivedAt && !dto.overrideReason) {
      throw new ConflictException({ message: 'No manager evaluation is on file. Collect it, or give an override reason.', code: 'EVALUATION_REQUIRED' });
    }
    const emp = r.employee;
    const change = (field: string, o: string | null, n: string | null) => ({ employeeId: emp.id, field, oldValue: o, newValue: n, changedBy: actor.id, changedByEmail: actor.email });
    const note = dto.overrideReason ? `Decided without evaluation: ${dto.overrideReason}` : null;
    const remarks = [dto.remarks, note].filter(Boolean).join(' | ') || r.remarks;

    if (dto.decision === ProbationDecision.CONFIRM) {
      await this.dataSource.transaction(async (m) => {
        await m.update(ProbationRecord, id, { status: ProbationStatus.CONFIRMED, confirmationDate: date, closedOn: date, finalDecision: 'permanent', remarks });
        await m.update(Employee, emp.id, { employmentType: EmploymentType.PERMANENT, confirmationDate: date });
        await m.insert(EmployeeChange, [change('employmentType', emp.employmentType, 'permanent'), change('confirmationDate', emp.confirmationDate, date)]);
      });
    } else if (dto.decision === ProbationDecision.EXTEND) {
      if (!dto.extensionMonths) throw new BadRequestException('extensionMonths is required to extend probation');
      if (!dto.reason) throw new BadRequestException('A reason is required to extend probation');
      const toEnd = addMonths(r.endDate, dto.extensionMonths);
      const ext: ProbationExtension = { fromEnd: r.endDate, toEnd, months: dto.extensionMonths, reason: dto.reason, decidedOn: date, decidedBy: actor.email };
      await this.dataSource.transaction(async (m) => {
        await m.update(ProbationRecord, id, { status: ProbationStatus.EXTENDED, endDate: toEnd, extensions: [...r.extensions, ext], evaluationReceivedAt: null, finalDecision: 'extended', remarks });
        await m.update(Employee, emp.id, { probationEndDate: toEnd });
        await m.insert(EmployeeChange, [change('probationEndDate', emp.probationEndDate, toEnd)]);
      });
    } else {
      const last = dto.lastWorkingDate ?? date;
      if (last < date) throw new BadRequestException('Last working date cannot be before the decision date');
      await this.repo.update(id, { status: ProbationStatus.TERMINATED, closedOn: date, finalDecision: 'terminated', remarks });
      try {
        await this.separations.createForTermination(emp.id, { date, lastWorkingDate: last, remarks: dto.reason ?? dto.remarks }, actor, meta);
      } catch (e) {
        // Keep probation and separation consistent: undo if the separation could not be recorded.
        await this.repo.update(id, { status: r.status, closedOn: null, finalDecision: r.finalDecision, remarks: r.remarks });
        throw e;
      }
    }
    await this.audit.log({ action: `probation.${dto.decision}`, actor, entity: 'probation', entityId: id, after: { decision: dto.decision, date, months: dto.extensionMonths, overridden: !!dto.overrideReason }, meta });
    const empTitle =
      dto.decision === ProbationDecision.CONFIRM
        ? 'Probation confirmed'
        : dto.decision === ProbationDecision.EXTEND
          ? 'Probation extended'
          : 'Probation ended';
    const empMsg =
      dto.decision === ProbationDecision.CONFIRM
        ? `Congratulations! Your probation has been confirmed as permanent effective ${date}.`
        : dto.decision === ProbationDecision.EXTEND
          ? `Your probation has been extended by ${dto.extensionMonths} month(s). Reason: ${dto.reason}.`
          : `A probation termination decision was recorded effective ${date}.`;
    await this.notifications.notifyEmployees([emp.id], {
      category: 'probation',
      action: `probation.${dto.decision}`,
      title: empTitle,
      message: empMsg,
      link: `/employees/${emp.id}`,
      actor,
      entity: 'probation',
      entityId: id,
    });
    if (emp.managerId) {
      await this.notifications.notifyEmployees([emp.managerId], {
        category: 'probation',
        action: `probation.${dto.decision}`,
        title: 'Probation decision recorded',
        message: `Probation decision (${dto.decision}) recorded for ${nameOf(emp)} (${emp.employeeNo}).`,
        link: '/probation',
        actor,
        entity: 'probation',
        entityId: id,
      });
    }
    return this.get(id, actor);
  }

  /** Same columns and wording as the HR "Probation Assessment & Confirmation Tracker". */
  async exportXlsx(q: ListProbationDto, actor: AuthUser, meta: RequestMeta) {
    const lead = (await this.settings.all())['probation.evaluationLeadDays'];
    const qb = await this.scoped(actor);
    if (q.departmentId) qb.andWhere('e.departmentId = :dep', { dep: q.departmentId });
    if (q.businessId) qb.andWhere('e.businessId = :biz', { biz: q.businessId });
    if (q.dueMonth) {
      const m = monthRange(q.dueMonth);
      qb.andWhere('p.endDate BETWEEN :from AND :to', { from: m.from, to: m.to });
    }
    const rows = (await qb.orderBy('e.employeeNo', 'ASC').getMany()).map((r) => this.row(r, lead)).filter((r) => !q.status || r.displayStatus === q.status);
    const buf = await buildWorkbook({
      sheetName: 'PROBATION TRACKER',
      title: 'STANDARD PROBATION ASSESSMENT & CONFIRMATION TRACKER',
      headerRow: 4,
      headers: [
        'SL', 'EMPLOYEE ID', 'EMPLOYEE NAME', 'BUSINESS CONCERN', 'UNIT NAME', 'DEPARTMENT', 'DESIGNATION', 'JOINING DATE', 'PROBATION PERIOD', 'PROBATION END DATE',
        'REPORTING MANAGER', 'PERFORMANCE EVALUATION RECEIVED', 'CONFIRMATION STATUS', 'CONFIRMATION DATE', 'EXTENSION PERIOD', 'REASON FOR EXTENSION', 'FINAL DECISION', 'REMARKS',
      ],
      widths: [6, 14, 22, 16, 16, 16, 22, 14, 14, 14, 22, 16, 20, 14, 14, 26, 14, 28],
      rows: rows.map((r, i) => [
        i + 1, r.employeeNo, r.name, r.business, r.unit, r.department, r.designation, r.joiningDate, r.probationPeriod, r.endDate, r.manager, r.evaluationReceived,
        r.confirmationStatus, r.confirmationDate, r.extensionPeriod, r.extensionReason, r.finalDecisionLabel, r.remarks,
      ]),
    });
    await this.audit.log({ action: 'probation.export', actor, entity: 'probation', after: { rows: rows.length }, meta });
    return { buf, type: XLSX_TYPE };
  }
}

export { inRange };
