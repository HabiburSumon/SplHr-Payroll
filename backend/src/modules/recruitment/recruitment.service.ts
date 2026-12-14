import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { Page, toPage } from '../../common/dto/pagination.dto';
import { OPEN_STATUSES, RequisitionStatus, daysBetween, monthRange, today } from '../../common/hr';
import { AuthUser, RequestMeta } from '../../common/types';
import { XLSX_TYPE, buildWorkbook } from '../../common/xlsx';
import { AuditService } from '../audit/audit.service';
import { Department } from '../departments/department.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { BusinessConcern, Unit } from '../organisation/organisation.entity';
import { SettingsService } from '../organisation/settings.service';
import { CreateRequisitionDto, ListRequisitionsDto, UpdateRequisitionDto } from './recruitment.dto';
import { Requisition } from './requisition.entity';
import { ReqLite, buildRecruitmentDashboard, daysToFill, validateRequisition } from './recruitment.util';

export const STATUS_LABEL: Record<string, string> = {
  open: 'Open', pipeline: 'Pipeline', offer_sent: 'Offer Sent', joined: 'Joined', closed: 'Closed', hold: 'Hold', cancelled: 'Cancelled',
};
export const SOURCE_LABEL: Record<string, string> = {
  bdjobs: 'Bdjobs', linkedin: 'LinkedIn', referral: 'Referral', internal_reference: 'Internal Reference', agency: 'Agencies', other: 'Other',
};
export const DELAY_LABEL: Record<string, string> = {
  salary_mismatch: 'Salary mismatch', candidate_unavailable: 'Candidate unavailable', slow_interview_panel: 'Slow interview panel',
  skill_shortage: 'Skill shortage', budget_pending: 'Budget pending', delayed_approval: 'Delayed approval', other: 'Other',
};

const NULLABLE = [
  'businessId', 'unitId', 'gradeLevel', 'recruitmentOwner', 'jobCircularDate', 'source', 'cvShortlistedDate', 'firstInterviewDate',
  'secondInterviewDate', 'offerDate', 'offerDecision', 'joiningDate', 'delayReason', 'remarks',
] as const;

@Injectable()
export class RecruitmentService {
  constructor(
    @InjectRepository(Requisition) private readonly repo: Repository<Requisition>,
    @InjectRepository(Department) private readonly departments: Repository<Department>,
    @InjectRepository(BusinessConcern) private readonly businesses: Repository<BusinessConcern>,
    @InjectRepository(Unit) private readonly units: Repository<Unit>,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Adds the tracker's computed columns. */
  private decorate(r: Requisition) {
    const days = daysToFill(r);
    const open = OPEN_STATUSES.includes(r.status);
    const ageDays = open ? daysBetween(r.requisitionDate, today()) : null;
    return {
      ...r,
      totalDaysToFill: days,
      ageDays,
      totalDaysLabel: days !== null ? `${days} Days` : open ? 'Running' : '—',
      withinKpi: days === null ? null : days <= 30,
    };
  }

  private async checkRefs(dto: { businessId?: string | null; unitId?: string | null; departmentId?: string }) {
    if (dto.departmentId && !(await this.departments.exists({ where: { id: dto.departmentId, isActive: true } }))) {
      throw new BadRequestException('Department not found or inactive');
    }
    if (dto.businessId && !(await this.businesses.exists({ where: { id: dto.businessId, isActive: true } }))) {
      throw new BadRequestException('Business not found or inactive');
    }
    if (dto.unitId) {
      const u = await this.units.findOne({ where: { id: dto.unitId, isActive: true } });
      if (!u) throw new BadRequestException('Unit not found or inactive');
      if (u.businessId !== dto.businessId) throw new BadRequestException('This unit belongs to a different business');
    }
  }

  private query(q: Partial<ListRequisitionsDto>) {
    const qb = this.repo.createQueryBuilder('r').leftJoinAndSelect('r.department', 'd').leftJoinAndSelect('r.business', 'b').leftJoinAndSelect('r.unit', 'u');
    if (q.status) qb.andWhere('r.status = :st', { st: q.status });
    if (q.departmentId) qb.andWhere('r.departmentId = :dep', { dep: q.departmentId });
    if (q.businessId) qb.andWhere('r.businessId = :biz', { biz: q.businessId });
    if (q.source) qb.andWhere('r.source = :src', { src: q.source });
    if (q.critical !== undefined) qb.andWhere('r.critical = :cr', { cr: q.critical });
    if (q.month) {
      const m = monthRange(q.month);
      qb.andWhere('r.requisitionDate BETWEEN :from AND :to', { from: m.from, to: m.to });
    }
    if (q.search) {
      const term = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere(new Brackets((w) => w.where('r.position ILIKE :t', { t: term }).orWhere('r.reqNo ILIKE :t', { t: term }).orWhere('r.recruitmentOwner ILIKE :t', { t: term }).orWhere('r.requestedBy ILIKE :t', { t: term })));
    }
    return qb;
  }

  async list(q: ListRequisitionsDto): Promise<Page<unknown>> {
    const [rows, total] = await this.query(q).orderBy('r.requisitionDate', 'DESC').addOrderBy('r.reqNo', 'DESC').skip((q.page - 1) * q.limit).take(q.limit).getManyAndCount();
    return toPage(rows.map((r) => this.decorate(r)), total, q.page, q.limit);
  }

  async get(id: string) {
    const r = await this.query({}).where('r.id = :id', { id }).getOne();
    if (!r) throw new NotFoundException('Requisition not found');
    return this.decorate(r);
  }

  private async nextNo(): Promise<string> {
    const [{ n }] = await this.repo.query("SELECT nextval('requisition_no_seq') AS n");
    return `REQ-${String(n).padStart(6, '0')}`;
  }

  async create(dto: CreateRequisitionDto, actor: AuthUser, meta: RequestMeta) {
    await this.checkRefs(dto);
    const status = dto.status ?? RequisitionStatus.OPEN;
    const errs = validateRequisition({ ...dto, status });
    if (errs.length) throw new BadRequestException({ message: errs, code: 'INVALID_REQUISITION' });
    const saved = await this.repo.save(
      this.repo.create({
        ...dto,
        reqNo: await this.nextNo(),
        critical: dto.critical ?? false,
        status,
        createdBy: actor.id,
      } as Partial<Requisition>),
    );
    await this.audit.log({ action: 'requisition.create', actor, entity: 'requisition', entityId: saved.id, after: { ...saved }, meta });
    if (saved.critical) {
      await this.notifications.notifyWithPermission('recruitment:write', {
        category: 'recruitment',
        action: 'requisition.create',
        title: 'Critical requisition raised',
        message: `${saved.reqNo}: ${saved.position} (${saved.vacancyQty} vacancy) requires priority hiring.`,
        link: '/recruitment',
        actor,
        entity: 'requisition',
        entityId: saved.id,
      });
    }
    return this.get(saved.id);
  }

  async update(id: string, dto: UpdateRequisitionDto, actor: AuthUser, meta: RequestMeta) {
    const cur = await this.repo.findOne({ where: { id } });
    if (!cur) throw new NotFoundException('Requisition not found');
    const before = { ...cur };
    const patch = dto as Record<string, unknown>;
    for (const k of ['requisitionDate', 'departmentId', 'position', 'vacancyQty', 'requestedBy']) {
      if (k in patch && (patch[k] === null || patch[k] === '')) throw new BadRequestException(`${k} cannot be empty`);
    }
    const next = { ...cur } as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch)) next[k] = v === '' ? null : v;
    if ('businessId' in patch && !('unitId' in patch) && patch.businessId !== cur.businessId) next.unitId = null;
    await this.checkRefs({ businessId: next.businessId as string | null, unitId: next.unitId as string | null, departmentId: patch.departmentId as string | undefined });
    const errs = validateRequisition(next as never);
    if (errs.length) throw new BadRequestException({ message: errs, code: 'INVALID_REQUISITION' });
    for (const k of NULLABLE) if (k in next && next[k] === undefined) next[k] = null;
    await this.repo.save({ ...(next as object), id } as Requisition);
    await this.audit.log({ action: 'requisition.update', actor, entity: 'requisition', entityId: id, before, after: next, meta });
    const nextStatus = next.status as RequisitionStatus;
    if (
      nextStatus !== before.status &&
      [RequisitionStatus.OFFER_SENT, RequisitionStatus.JOINED, RequisitionStatus.HOLD, RequisitionStatus.CANCELLED].includes(nextStatus)
    ) {
      await this.notifications.notifyWithPermission('recruitment:write', {
        category: 'recruitment',
        action: 'requisition.status',
        title: `Requisition ${STATUS_LABEL[nextStatus] ?? nextStatus}`,
        message: `${cur.reqNo} (${cur.position}) moved to ${STATUS_LABEL[nextStatus] ?? nextStatus}.`,
        link: '/recruitment',
        actor,
        entity: 'requisition',
        entityId: id,
      });
    }
    return this.get(id);
  }

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const r = await this.repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException('Requisition not found');
    await this.repo.softDelete(id);
    await this.audit.log({ action: 'requisition.delete', actor, entity: 'requisition', entityId: id, before: { ...r }, meta });
  }

  async dashboard(month?: string) {
    const rows = await this.repo.createQueryBuilder('r').leftJoin('r.department', 'd').addSelect('d.name').getMany();
    const lite: ReqLite[] = rows.map((r) => ({
      id: r.id, reqNo: r.reqNo, requisitionDate: r.requisitionDate, departmentName: r.department?.name ?? '—', position: r.position,
      owner: r.recruitmentOwner ?? '', critical: r.critical, vacancyQty: r.vacancyQty, source: r.source, offerDate: r.offerDate,
      offerDecision: r.offerDecision, joiningDate: r.joiningDate, status: r.status, delayReason: r.delayReason,
    }));
    return buildRecruitmentDashboard(lite, monthRange(month), today(), await this.settings.all());
  }

  /** Same columns, order and wording as the HR "Standard Recruitment KPI Tracker Format". */
  async exportXlsx(q: Partial<ListRequisitionsDto>, actor: AuthUser, meta: RequestMeta) {
    const rows = await this.query(q).orderBy('r.requisitionDate', 'ASC').addOrderBy('r.reqNo', 'ASC').take(20_000).getMany();
    const buf = await buildWorkbook({
      sheetName: 'RECRUITMENT KPI TRACKER',
      title: 'STANDARD RECRUITMENT KPI TRACKER FORMAT',
      headerRow: 4,
      headers: [
        'SL', 'REQUISITION DATE', 'BUSINESS NAME', 'UNIT NAME', 'DEPARTMENT', 'POSITION', 'GRADE/LEVEL', 'VACANCY QTY', 'REQUESTED BY',
        'RECRUITMENT OWNER', 'JOB CIRCULAR DATE', 'SOURCE', 'CV SHORTLISTED DATE', '1ST INTERVIEW DATE', '2ND INTERVIEW DATE', 'OFFER DATE',
        'OFFER ACCEPT/REJECT', 'JOINING DATE', 'TOTAL DAYS TO FILL', 'STATUS', 'DELAY REASON', 'REMARKS',
      ],
      widths: [6, 14, 16, 16, 16, 24, 14, 10, 18, 18, 14, 14, 14, 14, 14, 14, 14, 14, 14, 12, 22, 24],
      rows: rows.map((r, i) => {
        const d = this.decorate(r);
        return [
          i + 1, r.requisitionDate, r.business?.code ?? '', r.unit?.name ?? '', r.department?.name ?? '', r.position, r.gradeLevel, r.vacancyQty,
          r.requestedBy, r.recruitmentOwner, r.jobCircularDate, r.source ? SOURCE_LABEL[r.source] : '', r.cvShortlistedDate, r.firstInterviewDate,
          r.secondInterviewDate, r.offerDate, r.offerDecision ? r.offerDecision.charAt(0).toUpperCase() + r.offerDecision.slice(1) : '', r.joiningDate,
          d.totalDaysLabel, STATUS_LABEL[r.status], r.delayReason ? DELAY_LABEL[r.delayReason] : '', r.remarks ?? (d.withinKpi === true ? 'Within KPI' : ''),
        ];
      }),
    });
    await this.audit.log({ action: 'requisition.export', actor, entity: 'requisition', after: { rows: rows.length }, meta });
    return { buf, type: XLSX_TYPE };
  }
}
