import { monthRange, DelayReason, OfferDecision, RecruitmentSource, RequisitionStatus } from '../../common/hr';
import { KPI_DEFAULTS, KpiValues } from '../organisation/settings.service';
import { ReqLite, buildRecruitmentDashboard, daysToFill, isOpenAt, validateRequisition } from './recruitment.util';

const S = { ...KPI_DEFAULTS } as KpiValues;
const base = (o: Partial<ReqLite>): ReqLite => ({
  id: 'x', reqNo: 'REQ-1', requisitionDate: '2026-05-05', departmentName: 'Sales', position: 'TM', owner: 'Rabeya', critical: false, vacancyQty: 1,
  source: RecruitmentSource.BDJOBS, offerDate: null, offerDecision: null, joiningDate: null, status: RequisitionStatus.OPEN, delayReason: null, ...o,
});

describe('validateRequisition', () => {
  it('accepts the HR sample row', () => {
    expect(validateRequisition({ requisitionDate: '2026-05-05', jobCircularDate: '2026-05-01', cvShortlistedDate: '2026-05-10', firstInterviewDate: '2026-05-14', offerDate: '2026-05-18', joiningDate: '2026-05-25', status: RequisitionStatus.CLOSED, offerDecision: OfferDecision.ACCEPTED })).toEqual([]);
  });
  it('rejects dates out of order and inconsistent status', () => {
    const e = validateRequisition({ requisitionDate: '2026-05-05', cvShortlistedDate: '2026-05-10', firstInterviewDate: '2026-05-08', status: RequisitionStatus.JOINED });
    expect(e.join(' ')).toMatch(/1st interview date cannot be before cv shortlisted/i);
    expect(e.join(' ')).toMatch(/needs a joining date/);
  });
  it('requires an offer date for decisions and Offer Sent', () => {
    expect(validateRequisition({ requisitionDate: '2026-05-05', offerDecision: OfferDecision.ACCEPTED, status: RequisitionStatus.OPEN }).length).toBe(1);
    expect(validateRequisition({ requisitionDate: '2026-05-05', status: RequisitionStatus.OFFER_SENT }).length).toBe(1);
  });
  it('blocks joining dates on open requisitions', () => {
    expect(validateRequisition({ requisitionDate: '2026-05-05', joiningDate: '2026-05-30', status: RequisitionStatus.OPEN }).length).toBe(1);
  });
});

describe('open / aging logic', () => {
  it('counts days to fill like the sample (20 and 22 days)', () => {
    expect(daysToFill({ requisitionDate: '2026-05-05', joiningDate: '2026-05-25' })).toBe(20);
    expect(daysToFill({ requisitionDate: '2026-05-10', joiningDate: null })).toBeNull();
  });
  it('knows whether a requisition was open on a past day', () => {
    const r = base({ status: RequisitionStatus.CLOSED, joiningDate: '2026-05-25' });
    expect(isOpenAt(r, '2026-05-20')).toBe(true);
    expect(isOpenAt(r, '2026-05-25')).toBe(false);
    expect(isOpenAt(r, '2026-05-01')).toBe(false); // not raised yet
    expect(isOpenAt(base({ status: RequisitionStatus.CANCELLED }), '2026-05-20')).toBe(false);
    expect(isOpenAt(base({ status: RequisitionStatus.HOLD }), '2026-05-20')).toBe(true);
  });
});

describe('buildRecruitmentDashboard', () => {
  const rows: ReqLite[] = [
    base({ id: '1', reqNo: 'R1', requisitionDate: '2026-05-05', status: RequisitionStatus.CLOSED, joiningDate: '2026-05-25', offerDate: '2026-05-18', offerDecision: OfferDecision.ACCEPTED }),
    base({ id: '2', reqNo: 'R2', requisitionDate: '2026-05-08', departmentName: 'IT', owner: 'HR Team', critical: true, source: RecruitmentSource.LINKEDIN, delayReason: DelayReason.SKILL_SHORTAGE }),
    base({ id: '3', reqNo: 'R3', requisitionDate: '2026-05-10', departmentName: 'HR', status: RequisitionStatus.CLOSED, joiningDate: '2026-06-01', offerDate: '2026-05-20', offerDecision: OfferDecision.ACCEPTED, source: RecruitmentSource.REFERRAL }),
    base({ id: '4', reqNo: 'R4', requisitionDate: '2026-05-12', offerDate: '2026-05-28', offerDecision: OfferDecision.REJECTED, status: RequisitionStatus.PIPELINE, delayReason: DelayReason.SALARY_MISMATCH }),
  ];
  const d = buildRecruitmentDashboard(rows, monthRange('2026-05'), '2026-07-01', S);
  const k = Object.fromEntries(d.kpis.map((x) => [x.key, x]));

  it('summarises the month', () => {
    expect(k.received.actual).toBe(4);
    expect(k.closed.actual).toBe(1); // R3 joined in June
    expect(k.timeToFill.actual).toBe(20);
    expect(k.timeToFill.light).toBe('green');
    expect(k.timeToFill.label).toBe('Achieved');
  });
  it('rates offer acceptance against the 80% target', () => {
    expect(k.acceptance.actual).toBe(66.7); // 2 accepted of 3 offers in May
    expect(k.acceptance.light).toBe('red'); // below the 70% warning line
    const june = buildRecruitmentDashboard([...rows, base({ id: '5', requisitionDate: '2026-06-02', offerDate: '2026-06-10', offerDecision: OfferDecision.ACCEPTED }), base({ id: '6', requisitionDate: '2026-06-03', offerDate: '2026-06-11', offerDecision: OfferDecision.ACCEPTED }), base({ id: '7', requisitionDate: '2026-06-04', offerDate: '2026-06-12', offerDecision: OfferDecision.ACCEPTED }), base({ id: '8', requisitionDate: '2026-06-04', offerDate: '2026-06-12', offerDecision: OfferDecision.REJECTED })], monthRange('2026-06'), '2026-07-01', S);
    const jk = Object.fromEntries(june.kpis.map((x) => [x.key, x]));
    expect(jk.acceptance.actual).toBe(75); // 3 of 4: Need Improvement, like the HR sheet's 78% example
    expect(jk.acceptance.light).toBe('yellow');
    expect(jk.acceptance.label).toBe('Need Improvement');
  });
  it('flags open critical and delayed positions as of month end', () => {
    expect(k.openCritical.actual).toBe(1);
    expect(k.openCritical.light).toBe('red');
    expect(k.delayed.actual).toBe(0); // on 31 May the oldest open position is 23 days old
    const june = buildRecruitmentDashboard(rows, monthRange('2026-06'), '2026-07-01', S);
    const jk = Object.fromEntries(june.kpis.map((x) => [x.key, x]));
    expect(jk.delayed.actual).toBe(2); // R2 and R4 are still open on 30 June (R3 joined on 1 June)
    expect(jk.delayed.label).toBe('Review Needed');
    expect(jk.openCritical.actual).toBe(1);
  });
  it('fills aging buckets from open positions', () => {
    const b = Object.fromEntries(d.aging.map((x) => [x.key, x.positions]));
    expect(b['16-30']).toBe(3);
    expect(d.aging.reduce((n, x) => n + x.positions, 0)).toBe(3);
  });
  it('summarises sources, delay reasons, departments and owners', () => {
    expect(d.sources.find((s) => s.name === 'linkedin')?.requisitions).toBe(1);
    expect(d.delayReasons.map((x) => x.reason).sort()).toEqual(['salary_mismatch', 'skill_shortage']);
    expect(d.departments.map((x) => x.name).sort()).toEqual(['HR', 'IT', 'Sales']);
    expect(d.owners.find((o) => o.name === 'HR Team')?.open).toBe(1);
  });
});
