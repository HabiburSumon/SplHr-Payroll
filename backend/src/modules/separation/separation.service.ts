import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { Page, toPage } from '../../common/dto/pagination.dto';
import { EmployeeStatus, UserStatus } from '../../common/enums';
import { ExitCategory, LeavingReason, SeparationStatus, addDays, lengthOfService, monthRange, today } from '../../common/hr';
import { AuthUser, RequestMeta } from '../../common/types';
import { XLSX_TYPE, buildWorkbook } from '../../common/xlsx';
import { AuditService } from '../audit/audit.service';
import { RefreshToken } from '../auth/refresh-token.entity';
import { Department } from '../departments/department.entity';
import { Employee, EmployeeChange } from '../employees/employee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../organisation/settings.service';
import { User } from '../users/user.entity';
import { AcceptDto, CreateSeparationDto, ListSeparationsDto, SubmitResignationDto, UpdateSeparationDto } from './separation.dto';
import { SepLite, buildSeparationAnalytics } from './separation.util';
import { SeparationRecord, SeparationSnapshot } from './separation.entity';

export const SYSTEM_ACTOR: AuthUser = {
  id: '00000000-0000-0000-0000-000000000000', email: 'system@scheduler', employeeId: null, photoUrl: null, roles: [], permissions: [], scope: 'all' as never, mustChangePassword: false,
};

export const REASON_LABEL: Record<string, string> = {
  better_opportunity: 'Better Opportunity', personal_reason: 'Personal Reason', higher_studies: 'Higher Studies', relocation: 'Relocation', health: 'Health',
  salary_concern: 'Salary Concern', career_growth: 'Career Growth', manager_or_culture: 'Manager / Culture', performance: 'Performance', misconduct: 'Misconduct',
  contract_end: 'Contract End', retirement: 'Retirement', terminated_during_probation: 'Terminated During Probation', other: 'Other',
};

@Injectable()
export class SeparationsService {
  private readonly logger = new Logger(SeparationsService.name);

  constructor(
    @InjectRepository(SeparationRecord) private readonly repo: Repository<SeparationRecord>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly notifications: NotificationsService,
  ) {}

  private decorate(r: SeparationRecord) {
    return { ...r, lengthOfService: lengthOfService(r.snapshot.joiningDate, r.lastWorkingDate) };
  }

  private async snapshot(m: EntityManager, employeeId: string): Promise<{ emp: Employee; snap: SeparationSnapshot }> {
    const emp = await m.findOne(Employee, { where: { id: employeeId }, relations: { business: true, unit: true, department: true, designation: true, grade: true, manager: true } });
    if (!emp) throw new NotFoundException('Employee not found');
    if (![EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE].includes(emp.status)) throw new BadRequestException('This employee is not currently employed');
    return {
      emp,
      snap: {
        employeeNo: emp.employeeNo,
        name: `${emp.firstName} ${emp.lastName ?? ''}`.trim(),
        business: emp.business?.code ?? null,
        unit: emp.unit?.name ?? null,
        department: emp.department?.name ?? null,
        designation: emp.designation?.name ?? null,
        grade: emp.grade?.code ?? null,
        manager: emp.manager ? `${emp.manager.firstName} ${emp.manager.lastName ?? ''}`.trim() : null,
        joiningDate: emp.joiningDate,
      },
    };
  }

  private async setEmployeeStatus(m: EntityManager, empId: string, to: EmployeeStatus, actor: AuthUser) {
    const cur = await m.findOneOrFail(Employee, { where: { id: empId } });
    if (cur.status === to) return;
    await m.update(Employee, empId, { status: to });
    await m.insert(EmployeeChange, { employeeId: empId, field: 'status', oldValue: cur.status, newValue: to, changedBy: actor.id, changedByEmail: actor.email });
  }

  private checkDates(resignation: string, last: string) {
    if (last < resignation) throw new BadRequestException('Last working date cannot be before the resignation date');
  }

  private async assertNoOpen(employeeId: string) {
    if (await this.repo.exists({ where: [{ employeeId, status: SeparationStatus.SUBMITTED }, { employeeId, status: SeparationStatus.ACCEPTED }] })) {
      throw new ConflictException('This employee already has an open resignation or separation');
    }
  }

  // ---------------------------------------------------------------- create
  async create(dto: CreateSeparationDto, actor: AuthUser, meta: RequestMeta) {
    this.checkDates(dto.resignationDate, dto.lastWorkingDate);
    const status = dto.status ?? SeparationStatus.ACCEPTED;
    if (![SeparationStatus.ACCEPTED, SeparationStatus.COMPLETED].includes(status)) throw new BadRequestException('status must be accepted or completed');
    if (status === SeparationStatus.COMPLETED && dto.lastWorkingDate > today()) throw new BadRequestException('A separation cannot be completed before the last working date');
    await this.assertNoOpen(dto.employeeId);
    const saved = await this.dataSource.transaction(async (m) => {
      const { snap } = await this.snapshot(m, dto.employeeId);
      const rec = await m.save(
        m.create(SeparationRecord, {
          employeeId: dto.employeeId, snapshot: snap, status: SeparationStatus.ACCEPTED, resignationDate: dto.resignationDate, lastWorkingDate: dto.lastWorkingDate,
          reasonForLeaving: dto.reasonForLeaving, exitCategory: dto.exitCategory, replacementRequired: dto.replacementRequired ?? false,
          criticalPosition: dto.criticalPosition ?? false, exitInterviewCompleted: dto.exitInterviewCompleted ?? false, remarks: dto.remarks ?? null, createdBy: actor.id,
        }),
      );
      await this.setEmployeeStatus(m, dto.employeeId, EmployeeStatus.ON_NOTICE, actor);
      return rec;
    });
    await this.audit.log({ action: 'separation.create', actor, entity: 'separation', entityId: saved.id, after: { ...saved, snapshot: undefined }, meta });
    await this.events.emitAsync('separation.created', { employeeId: dto.employeeId, separationId: saved.id, category: dto.exitCategory, resignationDate: dto.resignationDate });
    const empSummary = await this.notifications.employeeSummary(dto.employeeId);
    await this.notifications.notifyEmployees([dto.employeeId], {
      category: 'separation',
      action: 'separation.create',
      title: 'Separation recorded',
      message: `A separation record was created with last working day ${dto.lastWorkingDate}.`,
      link: '/separations',
      actor,
      entity: 'separation',
      entityId: saved.id,
    });
    if (empSummary?.managerId) {
      await this.notifications.notifyEmployees([empSummary.managerId], {
        category: 'separation',
        action: 'separation.create',
        title: 'Team separation recorded',
        message: `${empSummary.name} (${empSummary.employeeNo}) is on notice until ${dto.lastWorkingDate}.`,
        link: '/separations',
        actor,
        entity: 'separation',
        entityId: saved.id,
      });
    }
    if (status === SeparationStatus.COMPLETED) return this.complete(saved.id, actor, meta);
    return this.get(saved.id);
  }

  /** An employee hands in their own resignation. HR must accept it before it takes effect. */
  async submit(dto: SubmitResignationDto, actor: AuthUser, meta: RequestMeta) {
    if (!actor.employeeId) throw new ForbiddenException({ message: 'Your login is not linked to an employee record', code: 'NO_EMPLOYEE' });
    const notice = (await this.settings.all())['separation.noticeDays'];
    const resignationDate = today();
    const lastWorkingDate = dto.lastWorkingDate ?? addDays(resignationDate, notice);
    this.checkDates(resignationDate, lastWorkingDate);
    await this.assertNoOpen(actor.employeeId);
    const saved = await this.dataSource.transaction(async (m) => {
      const { snap } = await this.snapshot(m, actor.employeeId!);
      return m.save(
        m.create(SeparationRecord, {
          employeeId: actor.employeeId!, snapshot: snap, status: SeparationStatus.SUBMITTED, resignationDate, lastWorkingDate,
          reasonForLeaving: dto.reasonForLeaving, exitCategory: ExitCategory.VOLUNTARY, remarks: dto.remarks ?? null, createdBy: actor.id,
        }),
      );
    });
    await this.audit.log({ action: 'separation.submit', actor, entity: 'separation', entityId: saved.id, after: { resignationDate, lastWorkingDate, reason: dto.reasonForLeaving }, meta });
    await this.events.emitAsync('separation.created', { employeeId: actor.employeeId, separationId: saved.id, category: ExitCategory.VOLUNTARY, resignationDate });
    const empSummary = await this.notifications.employeeSummary(actor.employeeId);
    const submitMsg = `${saved.snapshot.name} (${saved.snapshot.employeeNo}) submitted a resignation (last working day ${lastWorkingDate}).`;
    await this.notifications.notifyWithPermission('separation:write', {
      category: 'separation',
      action: 'separation.submit',
      title: 'Resignation submitted',
      message: submitMsg,
      link: '/separations',
      actor,
      entity: 'separation',
      entityId: saved.id,
    });
    if (empSummary?.managerId) {
      await this.notifications.notifyEmployees([empSummary.managerId], {
        category: 'separation',
        action: 'separation.submit',
        title: 'Direct report resignation submitted',
        message: submitMsg,
        link: '/separations',
        actor,
        entity: 'separation',
        entityId: saved.id,
      });
    }
    return this.get(saved.id);
  }

  /** Used when probation is terminated: records an involuntary, already-accepted separation. */
  async createForTermination(employeeId: string, p: { date: string; lastWorkingDate: string; remarks?: string }, actor: AuthUser, meta: RequestMeta) {
    return this.create(
      { employeeId, resignationDate: p.date, lastWorkingDate: p.lastWorkingDate, reasonForLeaving: LeavingReason.TERMINATED_PROBATION, exitCategory: ExitCategory.INVOLUNTARY, replacementRequired: true, remarks: p.remarks },
      actor,
      meta,
    );
  }

  // --------------------------------------------------------------- workflow
  private async load(id: string) {
    const r = await this.repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException('Separation record not found');
    return r;
  }

  async accept(id: string, dto: AcceptDto, actor: AuthUser, meta: RequestMeta) {
    const r = await this.load(id);
    if (r.status !== SeparationStatus.SUBMITTED) throw new BadRequestException('Only a submitted resignation can be accepted');
    const last = dto.lastWorkingDate ?? r.lastWorkingDate;
    this.checkDates(r.resignationDate, last);
    await this.dataSource.transaction(async (m) => {
      await m.update(SeparationRecord, id, { status: SeparationStatus.ACCEPTED, lastWorkingDate: last, remarks: dto.remarks ?? r.remarks });
      await this.setEmployeeStatus(m, r.employeeId, EmployeeStatus.ON_NOTICE, actor);
    });
    await this.audit.log({ action: 'separation.accept', actor, entity: 'separation', entityId: id, before: { status: r.status, lastWorkingDate: r.lastWorkingDate }, after: { status: 'accepted', lastWorkingDate: last }, meta });
    const empSummary = await this.notifications.employeeSummary(r.employeeId);
    await this.notifications.notifyEmployees([r.employeeId], {
      category: 'separation',
      action: 'separation.accept',
      title: 'Resignation accepted',
      message: `Your resignation was accepted by HR. Last working day: ${last}.`,
      link: '/separations',
      actor,
      entity: 'separation',
      entityId: id,
    });
    if (empSummary?.managerId) {
      await this.notifications.notifyEmployees([empSummary.managerId], {
        category: 'separation',
        action: 'separation.accept',
        title: 'Team resignation accepted',
        message: `${r.snapshot.name} (${r.snapshot.employeeNo}) resignation was accepted (last working day ${last}).`,
        link: '/separations',
        actor,
        entity: 'separation',
        entityId: id,
      });
    }
    return this.get(id);
  }

  async reject(id: string, reason: string, actor: AuthUser, meta: RequestMeta) {
    const r = await this.load(id);
    if (r.status !== SeparationStatus.SUBMITTED) throw new BadRequestException('Only a submitted resignation can be rejected');
    await this.repo.update(id, { status: SeparationStatus.REJECTED, remarks: [r.remarks, `Rejected: ${reason}`].filter(Boolean).join(' | ') });
    await this.audit.log({ action: 'separation.reject', actor, entity: 'separation', entityId: id, after: { reason }, meta });
    await this.events.emitAsync('separation.withdrawn', { employeeId: r.employeeId, resignationDate: r.resignationDate });
    await this.notifications.notifyEmployees([r.employeeId], {
      category: 'separation',
      action: 'separation.reject',
      title: 'Resignation declined',
      message: `Your resignation request was declined by HR: ${reason}.`,
      link: '/separations',
      actor,
      entity: 'separation',
      entityId: id,
    });
    return this.get(id);
  }

  async withdraw(id: string, actor: AuthUser, meta: RequestMeta) {
    const r = await this.load(id);
    const isOwner = !!actor.employeeId && actor.employeeId === r.employeeId && actor.permissions.includes('separation:submit');
    if (!isOwner && !actor.permissions.includes('separation:write')) throw new ForbiddenException({ message: 'You cannot withdraw this resignation', code: 'FORBIDDEN' });
    if (![SeparationStatus.SUBMITTED, SeparationStatus.ACCEPTED].includes(r.status)) throw new BadRequestException('Only an open resignation can be withdrawn');
    await this.dataSource.transaction(async (m) => {
      await m.update(SeparationRecord, id, { status: SeparationStatus.WITHDRAWN });
      await this.setEmployeeStatus(m, r.employeeId, EmployeeStatus.ACTIVE, actor);
    });
    await this.audit.log({ action: 'separation.withdraw', actor, entity: 'separation', entityId: id, meta });
    await this.events.emitAsync('separation.withdrawn', { employeeId: r.employeeId, resignationDate: r.resignationDate });
    const empSummary = await this.notifications.employeeSummary(r.employeeId);
    if (actor.employeeId === r.employeeId) {
      const msg = `${r.snapshot.name} (${r.snapshot.employeeNo}) withdrew their resignation request.`;
      await this.notifications.notifyWithPermission('separation:write', {
        category: 'separation',
        action: 'separation.withdraw',
        title: 'Resignation withdrawn',
        message: msg,
        link: '/separations',
        actor,
        entity: 'separation',
        entityId: id,
      });
      if (empSummary?.managerId) {
        await this.notifications.notifyEmployees([empSummary.managerId], {
          category: 'separation',
          action: 'separation.withdraw',
          title: 'Resignation withdrawn',
          message: msg,
          link: '/separations',
          actor,
          entity: 'separation',
          entityId: id,
        });
      }
    } else {
      await this.notifications.notifyEmployees([r.employeeId], {
        category: 'separation',
        action: 'separation.withdraw',
        title: 'Resignation withdrawn',
        message: `Your resignation request was withdrawn by ${actor.email}.`,
        link: '/separations',
        actor,
        entity: 'separation',
        entityId: id,
      });
    }
    return this.get(id);
  }

  /** Final step: the employee is marked separated and their login is switched off. */
  async complete(id: string, actor: AuthUser, meta: RequestMeta) {
    const r = await this.load(id);
    if (r.status !== SeparationStatus.ACCEPTED) throw new BadRequestException('Only an accepted separation can be completed');
    if (r.lastWorkingDate > today()) throw new BadRequestException('The last working date has not arrived yet');
    const heads = await this.dataSource.getRepository(Department).count({ where: { headEmployeeId: r.employeeId, isActive: true } });
    if (heads) throw new ConflictException({ message: 'This employee heads a department. Assign another head first.', code: 'HEADS_DEPARTMENT' });
    await this.dataSource.transaction(async (m) => {
      await m.update(SeparationRecord, id, { status: SeparationStatus.COMPLETED, completedOn: today() });
      await this.setEmployeeStatus(m, r.employeeId, EmployeeStatus.SEPARATED, actor);
      const user = await m.findOne(User, { where: { employeeId: r.employeeId } });
      if (user) {
        await m.update(User, user.id, { status: UserStatus.INACTIVE });
        await m.update(RefreshToken, { userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() });
      }
    });
    await this.audit.log({ action: 'separation.complete', actor, entity: 'separation', entityId: id, after: { employeeId: r.employeeId, completedOn: today() }, meta });
    const empSummary = await this.notifications.employeeSummary(r.employeeId);
    if (empSummary?.managerId) {
      await this.notifications.notifyEmployees([empSummary.managerId], {
        category: 'separation',
        action: 'separation.complete',
        title: 'Separation completed',
        message: `${r.snapshot.name} (${r.snapshot.employeeNo}) completed separation.`,
        link: '/separations',
        actor,
        entity: 'separation',
        entityId: id,
      });
    }
    return this.get(id);
  }

  /** Daily job: finish every accepted separation whose last working day has passed. One failure never blocks the rest. */
  async completeDue(): Promise<{ completed: number; failed: { id: string; reason: string }[] }> {
    const due = await this.repo.createQueryBuilder('s').where('s.status = :st AND s.lastWorkingDate < :t', { st: SeparationStatus.ACCEPTED, t: today() }).getMany();
    const failed: { id: string; reason: string }[] = [];
    let completed = 0;
    for (const r of due) {
      try {
        await this.complete(r.id, SYSTEM_ACTOR, {});
        completed++;
      } catch (e) {
        failed.push({ id: r.id, reason: (e as Error).message });
        this.logger.warn(`Could not complete separation ${r.id}: ${(e as Error).message}`);
      }
    }
    return { completed, failed };
  }

  async update(id: string, dto: UpdateSeparationDto, actor: AuthUser, meta: RequestMeta) {
    const r = await this.load(id);
    if ([SeparationStatus.WITHDRAWN, SeparationStatus.REJECTED].includes(r.status)) throw new BadRequestException('This record is closed and cannot be edited');
    const next = { ...r, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) } as SeparationRecord;
    this.checkDates(next.resignationDate, next.lastWorkingDate);
    const before = { ...r, snapshot: undefined };
    await this.repo.update(id, {
      resignationDate: next.resignationDate, lastWorkingDate: next.lastWorkingDate, reasonForLeaving: next.reasonForLeaving, exitCategory: next.exitCategory,
      replacementRequired: next.replacementRequired, criticalPosition: next.criticalPosition, exitInterviewCompleted: next.exitInterviewCompleted, remarks: next.remarks,
    });
    await this.audit.log({ action: 'separation.update', actor, entity: 'separation', entityId: id, before, after: { ...dto }, meta });
    return this.get(id);
  }

  // ------------------------------------------------------------------ reads
  private query(q: Partial<ListSeparationsDto>) {
    const qb = this.repo.createQueryBuilder('s');
    if (q.status) qb.andWhere('s.status = :st', { st: q.status });
    if (q.exitCategory) qb.andWhere('s.exitCategory = :cat', { cat: q.exitCategory });
    if (q.month) {
      const m = monthRange(q.month);
      qb.andWhere('s.resignationDate BETWEEN :from AND :to', { from: m.from, to: m.to });
    }
    if (q.search) {
      const term = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere(`(s.snapshot->>'name' ILIKE :t OR s.snapshot->>'employeeNo' ILIKE :t OR s.snapshot->>'department' ILIKE :t)`, { t: term });
    }
    return qb;
  }

  async list(q: ListSeparationsDto): Promise<Page<unknown>> {
    const [rows, total] = await this.query(q).orderBy('s.resignationDate', 'DESC').addOrderBy('s.createdAt', 'DESC').skip((q.page - 1) * q.limit).take(q.limit).getManyAndCount();
    return toPage(rows.map((r) => this.decorate(r)), total, q.page, q.limit);
  }

  async mine(actor: AuthUser) {
    if (!actor.employeeId) return [];
    const rows = await this.repo.find({ where: { employeeId: actor.employeeId }, order: { createdAt: 'DESC' } });
    return rows.map((r) => this.decorate(r));
  }

  async get(id: string) {
    return this.decorate(await this.load(id));
  }

  private async headcountAt(d: string): Promise<number> {
    const [{ n }] = await this.repo.query(
      `SELECT COUNT(*) AS n FROM employees e
        WHERE e.deleted_at IS NULL AND e.joining_date <= $1
          AND NOT EXISTS (SELECT 1 FROM separation_records s WHERE s.employee_id = e.id AND s.status IN ('accepted','completed') AND s.last_working_date < $1)`,
      [d],
    );
    return Number(n);
  }

  async analytics(month?: string) {
    const range = monthRange(month);
    const rows = await this.repo.find();
    const lite: SepLite[] = rows.map((r) => ({
      id: r.id, status: r.status, resignationDate: r.resignationDate, lastWorkingDate: r.lastWorkingDate, category: r.exitCategory, reason: r.reasonForLeaving,
      department: r.snapshot.department ?? 'Unassigned', joiningDate: r.snapshot.joiningDate, criticalPosition: r.criticalPosition,
      replacementRequired: r.replacementRequired, exitInterviewCompleted: r.exitInterviewCompleted,
    }));
    const [start, end] = await Promise.all([this.headcountAt(`${range.month.slice(0, 4)}-01-01`), this.headcountAt(range.to)]);
    return buildSeparationAnalytics(lite, range, { start, end });
  }

  /** Same columns and wording as the HR "Detailed Resignation & Separation Record". */
  async exportXlsx(q: Partial<ListSeparationsDto>, actor: AuthUser, meta: RequestMeta) {
    const rows = await this.query(q).orderBy('s.resignationDate', 'ASC').take(20_000).getMany();
    const yn = (b: boolean) => (b ? 'Yes' : 'No');
    const buf = await buildWorkbook({
      sheetName: 'RESIGNATION & SEPARATION RECORD',
      title: 'DETAILED RESIGNATION & SEPARATION RECORD',
      headerRow: 4,
      headers: [
        'SL', 'EMPLOYEE ID', 'EMPLOYEE NAME', 'BUSINESS CONCERN', 'UNIT-NAME', 'DEPARTMENT', 'DESIGNATION', 'GRADE', 'JOINING DATE', 'RESIGNATION DATE',
        'LAST WORKING DATE', 'LENGTH OF SERVICE', 'REPORTING MANAGER', 'REASON FOR LEAVING', 'CATEGORY OF EXIT', 'REPLACEMENT REQUIRED', 'CRITICAL POSITION',
        'EXIT INTERVIEW COMPLETED', 'REMARKS',
      ],
      widths: [6, 14, 22, 16, 16, 16, 22, 10, 14, 14, 14, 18, 22, 24, 14, 14, 12, 14, 28],
      rows: rows.map((r, i) => [
        i + 1, r.snapshot.employeeNo, r.snapshot.name, r.snapshot.business, r.snapshot.unit, r.snapshot.department, r.snapshot.designation, r.snapshot.grade,
        r.snapshot.joiningDate, r.resignationDate, r.lastWorkingDate, lengthOfService(r.snapshot.joiningDate, r.lastWorkingDate), r.snapshot.manager,
        REASON_LABEL[r.reasonForLeaving], r.exitCategory === ExitCategory.VOLUNTARY ? 'Voluntary' : 'InVoluntary', yn(r.replacementRequired), yn(r.criticalPosition),
        yn(r.exitInterviewCompleted), r.remarks,
      ]),
    });
    await this.audit.log({ action: 'separation.export', actor, entity: 'separation', after: { rows: rows.length }, meta });
    return { buf, type: XLSX_TYPE };
  }
}
