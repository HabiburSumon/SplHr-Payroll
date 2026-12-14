import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import { DataScope, EmployeeStatus } from '../../common/enums';
import { Page, toPage } from '../../common/dto/pagination.dto';
import {
  Attendance, Light, TrainingNature, TrainingSource, TrainingStatus, avg, higherIsBetter, monthRange, pct, round, today,
} from '../../common/hr';
import { AuthUser, RequestMeta } from '../../common/types';
import { XLSX_TYPE, buildWorkbook } from '../../common/xlsx';
import { AuditService } from '../audit/audit.service';
import { EmployeeScopeService } from '../employees/employee-scope.service';
import { Employee } from '../employees/employee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../organisation/settings.service';
import { AddParticipantsDto, CreateSessionDto, EmployeeSummaryDto, ListSessionsDto, UpdateParticipantDto, UpdateSessionDto } from './training.dto';
import { TrainingParticipant, TrainingSession } from './training.entity';
import { coverageStatus, feedbackLight, followUp, hoursStatus, knowledgeLabel, suggestEvaluation } from './training.util';

export const CATEGORY_LABEL: Record<string, string> = {
  compliance: 'Compliance', technical: 'Technical', leadership: 'Leadership Development', soft_skills: 'Soft Skills', safety: 'Safety', erp_hris: 'ERP/HRIS', other: 'Other',
};
const EMPLOYED = [EmployeeStatus.ACTIVE, EmployeeStatus.ON_NOTICE];
const nameOf = (e: { firstName: string; lastName?: string | null }) => `${e.firstName} ${e.lastName ?? ''}`.trim();

@Injectable()
export class TrainingService {
  constructor(
    @InjectRepository(TrainingSession) private readonly sessions: Repository<TrainingSession>,
    @InjectRepository(TrainingParticipant) private readonly parts: Repository<TrainingParticipant>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    private readonly scope: EmployeeScopeService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ helpers
  private async nextNo(): Promise<string> {
    const [{ n }] = await this.sessions.query("SELECT nextval('training_session_no_seq') AS n");
    return `TRN-${String(n).padStart(6, '0')}`;
  }

  /** Participant rows the caller may see, joined to session and employee. */
  private async partsQb(user: AuthUser) {
    const qb = this.parts.createQueryBuilder('p').innerJoin('p.session', 's').innerJoin('p.employee', 'e');
    await this.scope.apply(qb as never, 'e', user);
    return qb;
  }

  private async loadSession(id: string) {
    const s = await this.sessions.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Training session not found');
    return s;
  }

  // ----------------------------------------------------------------- sessions
  async createSession(dto: CreateSessionDto, actor: AuthUser, meta: RequestMeta) {
    const status = dto.status ?? TrainingStatus.PLANNED;
    if (status === TrainingStatus.COMPLETED && dto.trainingDate > today()) throw new BadRequestException('A future session cannot be marked completed');
    const saved = await this.sessions.save(this.sessions.create({ ...dto, status, sessionNo: await this.nextNo(), createdBy: actor.id } as Partial<TrainingSession>));
    await this.audit.log({ action: 'training.create', actor, entity: 'training', entityId: saved.id, after: { ...saved }, meta });
    return saved;
  }

  async updateSession(id: string, dto: UpdateSessionDto, actor: AuthUser, meta: RequestMeta) {
    const cur = await this.loadSession(id);
    const next = { ...cur, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) } as TrainingSession;
    if (next.status === TrainingStatus.COMPLETED && next.trainingDate > today()) throw new BadRequestException('A future session cannot be marked completed');
    const before = { ...cur };
    await this.sessions.save({ ...next, id } as TrainingSession);
    await this.audit.log({ action: 'training.update', actor, entity: 'training', entityId: id, before, after: { ...dto }, meta });
    if (dto.status !== undefined || dto.trainingDate !== undefined || dto.topic !== undefined) {
      const enrolled = await this.parts.find({ where: { sessionId: id }, select: { employeeId: true } });
      await this.notifications.notifyEmployees(
        enrolled.map((p) => p.employeeId),
        {
          category: 'training',
          action: 'training.update',
          title: 'Training session updated',
          message: `Training "${next.topic}" (${next.trainingDate}) is marked ${next.status}.`,
          link: '/training',
          actor,
          entity: 'training',
          entityId: id,
        },
      );
    }
    return this.loadSession(id);
  }

  async deleteSession(id: string, actor: AuthUser, meta: RequestMeta) {
    const s = await this.loadSession(id);
    if (s.status === TrainingStatus.COMPLETED) throw new ConflictException('A completed session cannot be deleted. Cancel it instead, or correct it.');
    await this.sessions.delete(id);
    await this.audit.log({ action: 'training.delete', actor, entity: 'training', entityId: id, before: { ...s }, meta });
  }

  async listSessions(q: ListSessionsDto, user: AuthUser): Promise<Page<unknown>> {
    const qb = this.sessions.createQueryBuilder('s').leftJoinAndSelect('s.business', 'b');
    if (q.category) qb.andWhere('s.category = :cat', { cat: q.category });
    if (q.status) qb.andWhere('s.status = :st', { st: q.status });
    if (q.nature) qb.andWhere('s.nature = :nat', { nat: q.nature });
    if (q.month) {
      const m = monthRange(q.month);
      qb.andWhere('s.trainingDate BETWEEN :from AND :to', { from: m.from, to: m.to });
    }
    if (q.search) {
      const t = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere(new Brackets((w) => w.where('s.topic ILIKE :t', { t }).orWhere('s.trainer ILIKE :t', { t }).orWhere('s.sessionNo ILIKE :t', { t })));
    }
    if (user.scope !== DataScope.ALL) {
      const mine = await (await this.partsQb(user)).select('DISTINCT p.sessionId', 'sid').getRawMany<{ sid: string }>();
      if (!mine.length) return toPage([], 0, q.page, q.limit);
      qb.andWhere('s.id IN (:...sids)', { sids: mine.map((m) => m.sid) });
    }
    const [rows, total] = await qb.orderBy('s.trainingDate', 'DESC').addOrderBy('s.sessionNo', 'DESC').skip((q.page - 1) * q.limit).take(q.limit).getManyAndCount();
    const counts: { sid: string; total: string; present: string }[] = rows.length
      ? await this.parts.createQueryBuilder('p').select('p.sessionId', 'sid').addSelect('COUNT(*)', 'total').addSelect(`COUNT(*) FILTER (WHERE p.attendance = 'present')`, 'present')
          .where('p.sessionId IN (:...ids)', { ids: rows.map((r) => r.id) }).groupBy('p.sessionId').getRawMany()
      : [];
    const byId = new Map(counts.map((c) => [c.sid, c]));
    return toPage(rows.map((r) => ({ ...r, categoryLabel: CATEGORY_LABEL[r.category], enrolled: Number(byId.get(r.id)?.total ?? 0), present: Number(byId.get(r.id)?.present ?? 0) })), total, q.page, q.limit);
  }

  async getSession(id: string, user: AuthUser) {
    const s = await this.sessions.findOne({ where: { id }, relations: { business: true } });
    if (!s) throw new NotFoundException('Training session not found');
    const qb = (await this.partsQb(user)).select(['p', 'e.id', 'e.employeeNo', 'e.firstName', 'e.lastName', 'e.departmentId']).leftJoin('e.department', 'd').addSelect(['d.name']).andWhere('p.sessionId = :id', { id });
    if (user.scope !== DataScope.ALL && !(await qb.getCount())) throw new NotFoundException('Training session not found');
    const rows = await qb.orderBy('e.employeeNo', 'ASC').getMany();
    return {
      ...s,
      categoryLabel: CATEGORY_LABEL[s.category],
      participants: rows.map((p) => ({
        id: p.id, employeeId: p.employeeId, employeeNo: p.employee.employeeNo, name: nameOf(p.employee), department: p.employee.department?.name ?? null,
        attendance: p.attendance, preScore: p.preScore, postScore: p.postScore, feedbackScore: p.feedbackScore, evaluation: p.evaluation,
        suggestedEvaluation: suggestEvaluation(p.preScore, p.postScore), remarks: p.remarks,
      })),
    };
  }

  // -------------------------------------------------------------- participants
  async addParticipants(id: string, dto: AddParticipantsDto, actor: AuthUser, meta: RequestMeta) {
    const s = await this.loadSession(id);
    if (s.status === TrainingStatus.CANCELLED) throw new BadRequestException('This session is cancelled');
    if (!dto.employeeIds?.length && !dto.departmentId && !dto.businessId) throw new BadRequestException('Choose employees, a department or a business to enrol');
    const qb = this.employees.createQueryBuilder('e').select(['e.id']).where('e.status IN (:...st)', { st: EMPLOYED });
    const scopeConds: string[] = [];
    if (dto.employeeIds?.length) scopeConds.push('e.id IN (:...ids)');
    if (dto.departmentId) scopeConds.push('e.departmentId = :dep');
    if (dto.businessId) scopeConds.push('e.businessId = :biz');
    qb.andWhere(`(${scopeConds.join(' OR ')})`, { ids: dto.employeeIds ?? [], dep: dto.departmentId, biz: dto.businessId });
    const found = await qb.getMany();
    if (dto.employeeIds?.length && found.length < new Set(dto.employeeIds).size && !dto.departmentId && !dto.businessId) {
      throw new BadRequestException('One or more employees were not found or are no longer employed');
    }
    const existing = new Set((await this.parts.find({ where: { sessionId: id }, select: { employeeId: true } })).map((p) => p.employeeId));
    const fresh = found.filter((e) => !existing.has(e.id));
    if (fresh.length) {
      await this.parts.insert(fresh.map((e) => ({ sessionId: id, employeeId: e.id, attendance: Attendance.PRESENT })));
      await this.notifications.notifyEmployees(
        fresh.map((e) => e.id),
        {
          category: 'training',
          action: 'training.enrolled',
          title: 'Enrolled in training',
          message: `You were enrolled in "${s.topic}" on ${s.trainingDate} (${s.durationHours} hrs).`,
          link: '/training',
          actor,
          entity: 'training',
          entityId: id,
        },
      );
    }
    await this.audit.log({ action: 'training.participants.add', actor, entity: 'training', entityId: id, after: { added: fresh.length, skipped: found.length - fresh.length }, meta });
    return { added: fresh.length, alreadyEnrolled: found.length - fresh.length };
  }

  async updateParticipant(id: string, pid: string, dto: UpdateParticipantDto, actor: AuthUser, meta: RequestMeta) {
    const p = await this.parts.findOne({ where: { id: pid, sessionId: id } });
    if (!p) throw new NotFoundException('Participant not found');
    const next = { ...p, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) } as TrainingParticipant;
    if (dto.remarks === '') next.remarks = null;
    if (next.attendance === Attendance.ABSENT) {
      next.preScore = null; next.postScore = null; next.feedbackScore = null; next.evaluation = null;
    } else if (!dto.evaluation && !next.evaluation) {
      next.evaluation = suggestEvaluation(next.preScore, next.postScore);
    }
    await this.parts.save(next);
    await this.audit.log({ action: 'training.participant.update', actor, entity: 'training', entityId: id, after: { participantId: pid, ...dto }, meta });
    const session = await this.sessions.findOne({ where: { id }, select: { topic: true } });
    await this.notifications.notifyEmployees([p.employeeId], {
      category: 'training',
      action: 'training.participant.update',
      title: 'Training evaluation updated',
      message: `Your record for "${session?.topic ?? 'training'}" was updated (${next.attendance}${next.evaluation ? `, ${next.evaluation}` : ''}).`,
      link: '/training',
      actor,
      entity: 'training',
      entityId: id,
    });
    return next;
  }

  async removeParticipant(id: string, pid: string, actor: AuthUser, meta: RequestMeta) {
    const existing = await this.parts.findOne({ where: { id: pid, sessionId: id }, select: { id: true, employeeId: true } });
    if (!existing) throw new NotFoundException('Participant not found');
    await this.parts.delete({ id: pid, sessionId: id });
    await this.audit.log({ action: 'training.participant.remove', actor, entity: 'training', entityId: id, before: { participantId: pid }, meta });
    const session = await this.sessions.findOne({ where: { id }, select: { topic: true } });
    await this.notifications.notifyEmployees([existing.employeeId], {
      category: 'training',
      action: 'training.participant.remove',
      title: 'Removed from training session',
      message: `You were removed from "${session?.topic ?? 'a training session'}".`,
      link: '/training',
      actor,
      entity: 'training',
      entityId: id,
    });
  }

  // ---------------------------------------------------------------- analytics
  private async attended(user: AuthUser, from: string, to: string) {
    const qb = (await this.partsQb(user))
      .select(['p.id', 'p.employeeId', 'p.sessionId', 'p.feedbackScore', 'p.preScore', 'p.postScore', 's.id', 's.topic', 's.category', 's.source', 's.nature', 's.durationHours', 's.trainingDate', 's.businessImpact', 's.followUpRequired', 'e.id', 'e.departmentId'])
      .andWhere(`s.status = 'completed'`).andWhere(`p.attendance = 'present'`).andWhere('e.status IN (:...st)', { st: EMPLOYED })
      .andWhere('s.trainingDate BETWEEN :from AND :to', { from, to });
    return qb.getMany();
  }

  private async headcountByDept(user: AuthUser) {
    const qb = this.employees.createQueryBuilder('e').leftJoin('e.department', 'd').select(['e.id', 'e.departmentId', 'd.id', 'd.name']).where('e.status IN (:...st)', { st: EMPLOYED });
    await this.scope.apply(qb, 'e', user);
    return qb.getMany();
  }

  async dashboard(month: string | undefined, user: AuthUser) {
    const s = await this.settings.all();
    const m = monthRange(month);
    const ytd = { from: `${m.month.slice(0, 4)}-01-01`, to: m.to };
    const monthNo = Number(m.month.slice(5));
    const [ytdRows, people] = await Promise.all([this.attended(user, ytd.from, ytd.to), this.headcountByDept(user)]);
    const inMonth = ytdRows.filter((p) => p.session.trainingDate >= m.from && p.session.trainingDate <= m.to);

    // sessions conducted in the month (HR sees every completed session; others only those with someone in their scope)
    let sessionRows: { id: string; source: TrainingSource }[];
    if (user.scope === DataScope.ALL) {
      sessionRows = await this.sessions.find({ where: { status: TrainingStatus.COMPLETED }, select: { id: true, source: true, trainingDate: true } })
        .then((all) => all.filter((x) => x.trainingDate >= m.from && x.trainingDate <= m.to));
    } else {
      const seen = new Map<string, TrainingSource>();
      inMonth.forEach((p) => seen.set(p.sessionId, p.session.source));
      sessionRows = [...seen.entries()].map(([id, source]) => ({ id, source }));
    }

    // mandatory completion needs absentees too
    const mand = await (await this.partsQb(user)).select(['p.id', 'p.attendance']).andWhere(`s.status = 'completed'`).andWhere('s.nature = :n', { n: TrainingNature.MANDATORY })
      .andWhere('s.trainingDate BETWEEN :from AND :to', { from: m.from, to: m.to }).getMany();
    const mandatoryPct = pct(mand.filter((p) => p.attendance === Attendance.PRESENT).length, mand.length);

    const trainedYtd = new Set(ytdRows.map((p) => p.employeeId));
    const hoursYtd = ytdRows.reduce((n, p) => n + p.session.durationHours, 0);
    const avgPerTrained = trainedYtd.size ? round(hoursYtd / trainedYtd.size, 1) : null;
    const coveragePct = pct(trainedYtd.size, people.length);
    const feedback = avg(inMonth.map((p) => p.feedbackScore).filter((v): v is number => v !== null));
    const avgStatus = avgPerTrained === null ? null : hoursStatus(avgPerTrained, s['training.annualHoursTarget'], monthNo);
    const covLight = higherIsBetter(coveragePct, s['training.coverageTargetPct'], s['training.coverageWarnPct']);
    const mandLight = higherIsBetter(mandatoryPct, s['training.mandatoryCompletionPct'], 90);
    const fbLight = feedbackLight(feedback, s);
    const lbl = (l: Light | null) => (l === 'green' ? 'Achieved' : l === 'yellow' ? 'Need Improvement' : l === 'red' ? 'Attention Required' : '—');

    const kpis = [
      { key: 'sessions', item: 'Total Training Sessions Conducted', target: '—', actual: sessionRows.length, light: null as Light | null, label: '—' },
      { key: 'trained', item: 'Total Employees Trained', target: '—', actual: new Set(inMonth.map((p) => p.employeeId)).size, light: null, label: '—' },
      { key: 'avgHours', item: 'Avg Training Hours per Employee (YTD)', target: `> ${s['training.annualHoursTarget']} Hrs/year`, actual: avgPerTrained, unit: 'hrs', detail: avgStatus ? `Expected by this month: ${avgStatus.expected} hrs` : undefined, light: avgStatus?.light ?? null, label: avgStatus?.label ?? '—' },
      { key: 'mandatory', item: 'Mandatory Training Completion', target: `${s['training.mandatoryCompletionPct']}%`, actual: mandatoryPct, unit: '%', light: mandLight, label: lbl(mandLight) },
      { key: 'coverage', item: 'Department Coverage Rate (YTD)', target: `${s['training.coverageTargetPct']}%`, actual: coveragePct, unit: '%', detail: `${trainedYtd.size} of ${people.length} employees`, light: covLight, label: lbl(covLight) },
      { key: 'internal', item: 'Internal Training Sessions', target: '—', actual: sessionRows.filter((x) => x.source === TrainingSource.INTERNAL).length, light: null, label: '—' },
      { key: 'external', item: 'External Training Sessions', target: '—', actual: sessionRows.filter((x) => x.source === TrainingSource.EXTERNAL).length, light: null, label: '—' },
      { key: 'feedback', item: 'Training Feedback Score', target: `> ${s['training.feedbackTargetPct']}%`, actual: feedback, unit: '%', light: fbLight, label: lbl(fbLight) },
    ];

    // department analysis (year to date)
    const deptMap = new Map<string, { name: string; total: number }>();
    people.forEach((e) => {
      const k = e.departmentId ?? 'none';
      deptMap.set(k, { name: e.department?.name ?? 'Unassigned', total: (deptMap.get(k)?.total ?? 0) + 1 });
    });
    const departments = [...deptMap.entries()].map(([k, d]) => {
      const mine = ytdRows.filter((p) => (p.employee.departmentId ?? 'none') === k);
      const trained = new Set(mine.map((p) => p.employeeId)).size;
      const hours = round(mine.reduce((n, p) => n + p.session.durationHours, 0), 1);
      const cov = pct(trained, d.total);
      const st = coverageStatus(cov, s);
      return {
        department: d.name, totalEmployees: d.total, trained, coveragePct: cov, totalHours: hours, avgHoursPerEmployee: trained ? round(hours / trained, 1) : 0,
        light: st.light, status: st.label,
        action: st.label === 'Critical' ? 'Immediate action' : st.label === 'Need Improvement' ? 'Plan sessions for untrained staff' : '',
      };
    }).sort((a, b) => (a.coveragePct ?? 0) - (b.coveragePct ?? 0));

    // category tracker (year to date)
    const categories = Object.keys(CATEGORY_LABEL).map((c) => {
      const mine = ytdRows.filter((p) => p.session.category === c);
      return {
        category: c, label: CATEGORY_LABEL[c], sessions: new Set(mine.map((p) => p.sessionId)).size, participants: mine.length,
        hours: round(mine.reduce((n, p) => n + p.session.durationHours, 0), 1),
        internal: new Set(mine.filter((p) => p.session.source === TrainingSource.INTERNAL).map((p) => p.sessionId)).size,
        external: new Set(mine.filter((p) => p.session.source === TrainingSource.EXTERNAL).map((p) => p.sessionId)).size,
      };
    }).filter((c) => c.sessions > 0);

    // effectiveness of this month's sessions
    const bySession = new Map<string, typeof inMonth>();
    inMonth.forEach((p) => bySession.set(p.sessionId, [...(bySession.get(p.sessionId) ?? []), p]));
    const effectiveness = [...bySession.values()].map((ps) => {
      const sess = ps[0].session;
      const gains = ps.filter((p) => p.preScore !== null && p.postScore !== null).map((p) => p.postScore! - p.preScore!);
      const gain = avg(gains);
      const fb = avg(ps.map((p) => p.feedbackScore).filter((v): v is number => v !== null));
      return {
        sessionId: sess.id, topic: sess.topic, participants: ps.length, feedbackScore: fb, avgPreScore: avg(ps.map((p) => p.preScore).filter((v): v is number => v !== null)),
        avgPostScore: avg(ps.map((p) => p.postScore).filter((v): v is number => v !== null)), avgGain: gain, knowledgeImprovement: knowledgeLabel(gain, s),
        businessImpact: sess.businessImpact, followUpRequired: followUp(sess.followUpRequired, gain, fb, s),
      };
    }).sort((a, b) => a.topic.localeCompare(b.topic));

    return { month: m.month, window: { kpis: 'month', analysis: `${ytd.from} to ${ytd.to}` }, kpis, departments, categories, effectiveness, totals: { employees: people.length, trainedYtd: trainedYtd.size, hoursYtd: round(hoursYtd, 1) } };
  }

  /** Every employee's year-to-date hours against the target, like the HR "Employee Training Hours" sheet. */
  async employeeSummary(q: EmployeeSummaryDto, user: AuthUser): Promise<Page<unknown> & { target: number; expected: number }> {
    const s = await this.settings.all();
    const m = monthRange(q.month);
    const ytd = { from: `${m.month.slice(0, 4)}-01-01`, to: m.to };
    const target = s['training.annualHoursTarget'];
    const monthNo = Number(m.month.slice(5));
    const eq = this.employees.createQueryBuilder('e').leftJoin('e.department', 'd').leftJoin('e.designation', 'g')
      .select(['e.id', 'e.employeeNo', 'e.firstName', 'e.lastName', 'e.departmentId', 'd.id', 'd.name', 'g.id', 'g.name']).where('e.status IN (:...st)', { st: EMPLOYED });
    if (q.departmentId) eq.andWhere('e.departmentId = :dep', { dep: q.departmentId });
    if (q.search) {
      const t = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
      eq.andWhere('(e.firstName ILIKE :t OR e.lastName ILIKE :t OR e.employeeNo ILIKE :t)', { t });
    }
    await this.scope.apply(eq, 'e', user);
    const [emps, rows] = await Promise.all([eq.getMany(), this.attended(user, ytd.from, ytd.to)]);
    const ytdHours = new Map<string, number>();
    const mthHours = new Map<string, number>();
    rows.forEach((p) => {
      ytdHours.set(p.employeeId, (ytdHours.get(p.employeeId) ?? 0) + p.session.durationHours);
      if (p.session.trainingDate >= m.from) mthHours.set(p.employeeId, (mthHours.get(p.employeeId) ?? 0) + p.session.durationHours);
    });
    const out = emps.map((e) => {
      const y = round(ytdHours.get(e.id) ?? 0, 1);
      const st = hoursStatus(y, target, monthNo);
      return { id: e.id, employeeNo: e.employeeNo, name: nameOf(e), department: e.department?.name ?? null, designation: e.designation?.name ?? null, monthHours: round(mthHours.get(e.id) ?? 0, 1), ytdHours: y, targetHours: target, gap: Math.max(0, round(target - y, 1)), light: st.light, status: st.label };
    }).filter((r) => !q.light || r.light === q.light).sort((a, b) => a.ytdHours - b.ytdHours || a.employeeNo.localeCompare(b.employeeNo));
    const page = toPage(out.slice((q.page - 1) * q.limit, q.page * q.limit), out.length, q.page, q.limit);
    return { ...page, target, expected: hoursStatus(0, target, monthNo).expected };
  }

  /** Same columns and wording as the HR "Standard Training Tracker": one row per attendee. */
  async exportXlsx(q: { month?: string; category?: string }, actor: AuthUser, meta: RequestMeta) {
    const qb = (await this.partsQb(actor)).leftJoin('e.department', 'd').leftJoin('e.designation', 'g').leftJoin('e.business', 'b').leftJoin('e.unit', 'u')
      .select(['p', 's', 'e.employeeNo', 'e.firstName', 'e.lastName', 'd.name', 'g.name', 'b.code', 'u.name'])
      .andWhere(`s.status = 'completed'`);
    if (q.month) {
      const m = monthRange(q.month);
      qb.andWhere('s.trainingDate BETWEEN :from AND :to', { from: m.from, to: m.to });
    }
    if (q.category) qb.andWhere('s.category = :cat', { cat: q.category });
    const rows = await qb.orderBy('s.trainingDate', 'ASC').addOrderBy('e.employeeNo', 'ASC').take(50_000).getMany();
    const cap = (v: string | null) => (v ? v.charAt(0).toUpperCase() + v.slice(1).replace('_', ' ') : '');
    const buf = await buildWorkbook({
      sheetName: 'TRAINING TRACKER',
      title: 'STANDARD TRAINING TRACKER FORMAT',
      headerRow: 4,
      headers: [
        'SL', 'EMPLOYEE ID', 'EMPLOYEE NAME', 'BUSINESS CONCERN', 'UNIT NAME', 'DEPARTMENT', 'DESIGNATION', 'TRAINING TOPIC', 'TRAINING CATEGORY', 'TRAINING DATE',
        'DURATION (HOURS)', 'TRAINER / INSTITUTE', 'INTERNAL / EXTERNAL', 'MANDATORY / DEVELOPMENT', 'ATTENDANCE STATUS', 'PRE-TRAINING SCORE', 'POST-TRAINING SCORE',
        'EVALUATION RESULT', 'REMARKS',
      ],
      widths: [6, 14, 22, 16, 16, 16, 22, 30, 20, 14, 12, 22, 14, 16, 14, 12, 12, 16, 26],
      rows: rows.map((p, i) => [
        i + 1, p.employee.employeeNo, nameOf(p.employee), p.employee.business?.code ?? '', p.employee.unit?.name ?? '', p.employee.department?.name ?? '', p.employee.designation?.name ?? '',
        p.session.topic, CATEGORY_LABEL[p.session.category], p.session.trainingDate, p.session.durationHours, p.session.trainer, cap(p.session.source), cap(p.session.nature),
        cap(p.attendance), p.preScore, p.postScore, p.evaluation ? cap(p.evaluation) : '', p.remarks,
      ]),
    });
    await this.audit.log({ action: 'training.export', actor, entity: 'training', after: { rows: rows.length }, meta });
    return { buf, type: XLSX_TYPE };
  }
}

export { In };
