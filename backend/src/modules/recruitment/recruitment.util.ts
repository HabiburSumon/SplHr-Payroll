import {
  DelayReason, MonthRange, OPEN_STATUSES, OfferDecision, RecruitmentSource, RequisitionStatus,
  avg, daysBetween, higherIsBetter, inRange, lowerIsBetter, pct, DateStr, Light,
} from '../../common/hr';
import { KpiValues } from '../organisation/settings.service';

export interface ReqDates {
  requisitionDate: DateStr;
  jobCircularDate?: DateStr | null;
  cvShortlistedDate?: DateStr | null;
  firstInterviewDate?: DateStr | null;
  secondInterviewDate?: DateStr | null;
  offerDate?: DateStr | null;
  joiningDate?: DateStr | null;
  status: RequisitionStatus;
  offerDecision?: OfferDecision | null;
}

/**
 * Business rules for one tracker row. The HR sample data has circular dates *before* the requisition date,
 * so those two are deliberately not compared. The pipeline dates must run in order.
 */
export function validateRequisition(r: ReqDates): string[] {
  const errs: string[] = [];
  const chain: [string, DateStr | null | undefined][] = [
    ['CV shortlisted date', r.cvShortlistedDate],
    ['1st interview date', r.firstInterviewDate],
    ['2nd interview date', r.secondInterviewDate],
    ['Offer date', r.offerDate],
    ['Joining date', r.joiningDate],
  ];
  const present = chain.filter(([, d]) => !!d) as [string, DateStr][];
  for (let i = 1; i < present.length; i++) {
    if (present[i][1] < present[i - 1][1]) errs.push(`${present[i][0]} cannot be before ${present[i - 1][0].toLowerCase()}`);
  }
  if (r.offerDecision && !r.offerDate) errs.push('Offer accept/reject needs an offer date');
  if (r.status === RequisitionStatus.OFFER_SENT && !r.offerDate) errs.push('Status "Offer Sent" needs an offer date');
  if (r.status === RequisitionStatus.JOINED && !r.joiningDate) errs.push('Status "Joined" needs a joining date');
  if (r.joiningDate && ![RequisitionStatus.JOINED, RequisitionStatus.CLOSED].includes(r.status)) {
    errs.push('A joining date is only valid when the status is Joined or Closed');
  }
  if (r.offerDecision === OfferDecision.REJECTED && r.joiningDate) errs.push('A rejected offer cannot have a joining date');
  return errs;
}

export interface ReqLite {
  id: string;
  reqNo: string;
  requisitionDate: DateStr;
  departmentName: string;
  position: string;
  owner: string;
  critical: boolean;
  vacancyQty: number;
  source: RecruitmentSource | null;
  offerDate: DateStr | null;
  offerDecision: OfferDecision | null;
  joiningDate: DateStr | null;
  status: RequisitionStatus;
  delayReason: DelayReason | null;
}

/** Total days to fill: requisition to joining. Running positions have no final number yet. */
export const daysToFill = (r: Pick<ReqLite, 'requisitionDate' | 'joiningDate'>): number | null =>
  r.joiningDate ? daysBetween(r.requisitionDate, r.joiningDate) : null;

/** Open on a given day: raised by then, not cancelled/closed-without-joining, and nobody had joined yet. */
export function isOpenAt(r: ReqLite, d: DateStr): boolean {
  if (r.requisitionDate > d || r.status === RequisitionStatus.CANCELLED) return false;
  if (r.joiningDate) return r.joiningDate > d;
  return OPEN_STATUSES.includes(r.status);
}

export const AGING_BUCKETS = [
  { key: '0-15', label: '0–15 days', min: 0, max: 15 },
  { key: '16-30', label: '16–30 days', min: 16, max: 30 },
  { key: '31-45', label: '31–45 days', min: 31, max: 45 },
  { key: '45+', label: '45+ days', min: 46, max: Infinity },
] as const;

export interface Kpi {
  key: string;
  item: string;
  target: string;
  actual: number | string | null;
  unit?: string;
  light: Light | null;
  label: string;
}

const lbl = (light: Light | null, red: string): string =>
  light === 'green' ? 'Achieved' : light === 'yellow' ? 'Need Improvement' : light === 'red' ? red : '—';

export function buildRecruitmentDashboard(rows: ReqLite[], range: MonthRange, todayStr: DateStr, s: KpiValues) {
  const asOf = range.to < todayStr ? range.to : todayStr;
  const ytd = { from: `${range.month.slice(0, 4)}-01-01`, to: range.to };

  const received = rows.filter((r) => inRange(r.requisitionDate, range));
  const closed = rows.filter((r) => inRange(r.joiningDate, range) && [RequisitionStatus.JOINED, RequisitionStatus.CLOSED].includes(r.status));
  const fillDays = closed.map((r) => daysToFill(r)!).filter((n) => n !== null);
  const offers = rows.filter((r) => inRange(r.offerDate, range) && (r.offerDecision === OfferDecision.ACCEPTED || r.offerDecision === OfferDecision.REJECTED));
  const accepted = offers.filter((r) => r.offerDecision === OfferDecision.ACCEPTED).length;
  const open = rows.filter((r) => isOpenAt(r, asOf));
  const openCritical = open.filter((r) => r.critical);
  const delayed = open.filter((r) => daysBetween(r.requisitionDate, asOf) > s['recruitment.delayedDays']);

  const avgFill = avg(fillDays);
  const accRate = pct(accepted, offers.length);
  const fillLight = lowerIsBetter(avgFill, s['recruitment.timeToFillDays'], s['recruitment.timeToFillDays'] * 1.5);
  const accLight = higherIsBetter(accRate, s['recruitment.offerAcceptancePct'], s['recruitment.offerAcceptancePct'] - 10);
  const critTarget = s['recruitment.criticalOpenTarget'];
  const critLight: Light = openCritical.length <= critTarget ? 'green' : 'red';
  const delLight: Light = delayed.length === 0 ? 'green' : delayed.length <= 2 ? 'yellow' : 'red';

  const kpis: Kpi[] = [
    { key: 'received', item: 'Total Requisitions Received', target: '—', actual: received.length, light: null, label: '—' },
    { key: 'closed', item: 'Positions Closed', target: '—', actual: closed.length, light: null, label: '—' },
    { key: 'timeToFill', item: 'Avg Time to Fill', target: `< ${s['recruitment.timeToFillDays']} Days`, actual: avgFill, unit: 'days', light: fillLight, label: lbl(fillLight, 'Attention Required') },
    { key: 'acceptance', item: 'Offer Acceptance Rate', target: `> ${s['recruitment.offerAcceptancePct']}%`, actual: accRate, unit: '%', light: accLight, label: lbl(accLight, 'Attention Required') },
    { key: 'openCritical', item: 'Open Critical Positions', target: `${critTarget} Target`, actual: openCritical.length, light: critLight, label: lbl(critLight, 'Attention Required') },
    { key: 'delayed', item: `Delayed Positions (>${s['recruitment.delayedDays']} Days)`, target: '0', actual: delayed.length, light: delLight, label: lbl(delLight, 'Review Needed').replace('Need Improvement', 'Review Needed') },
  ];

  const aging = AGING_BUCKETS.map((b) => {
    const items = open.filter((r) => {
      const age = daysBetween(r.requisitionDate, asOf);
      return age >= b.min && age <= b.max;
    });
    return {
      key: b.key,
      label: b.label,
      positions: items.length,
      vacancies: items.reduce((n, r) => n + r.vacancyQty, 0),
      items: items
        .map((r) => ({ id: r.id, reqNo: r.reqNo, position: r.position, department: r.departmentName, owner: r.owner, critical: r.critical, ageDays: daysBetween(r.requisitionDate, asOf), status: r.status, delayReason: r.delayReason, filledOn: r.joiningDate && r.joiningDate > asOf ? r.joiningDate : null }))
        .sort((a, b2) => b2.ageDays - a.ageDays),
    };
  });

  const ytdRows = rows.filter((r) => inRange(r.requisitionDate, ytd));
  const group = (keyOf: (r: ReqLite) => string) => {
    const m = new Map<string, ReqLite[]>();
    ytdRows.forEach((r) => m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]));
    return [...m.entries()].map(([name, rs]) => {
      const offered = rs.filter((r) => r.offerDecision === OfferDecision.ACCEPTED || r.offerDecision === OfferDecision.REJECTED);
      const acc = offered.filter((r) => r.offerDecision === OfferDecision.ACCEPTED).length;
      const joined = rs.filter((r) => r.joiningDate);
      return {
        name,
        requisitions: rs.length,
        offers: offered.length,
        accepted: acc,
        offerAcceptancePct: pct(acc, offered.length),
        joined: joined.length,
        open: rs.filter((r) => isOpenAt(r, asOf)).length,
        delayed: rs.filter((r) => isOpenAt(r, asOf) && daysBetween(r.requisitionDate, asOf) > s['recruitment.delayedDays']).length,
        avgDaysToFill: avg(joined.map((r) => daysToFill(r)!)),
      };
    }).sort((a, b) => b.requisitions - a.requisitions);
  };

  const reasonMap = new Map<string, { reason: string; open: number; closed: number }>();
  ytdRows.filter((r) => r.delayReason).forEach((r) => {
    const e = reasonMap.get(r.delayReason!) ?? { reason: r.delayReason!, open: 0, closed: 0 };
    if (isOpenAt(r, asOf)) e.open++;
    else e.closed++;
    reasonMap.set(r.delayReason!, e);
  });

  return {
    month: range.month,
    asOf,
    window: { kpis: 'month', analysis: `${ytd.from} to ${ytd.to}` },
    kpis,
    aging,
    sources: group((r) => r.source ?? 'unspecified'),
    delayReasons: [...reasonMap.values()].map((x) => ({ ...x, total: x.open + x.closed })).sort((a, b) => b.total - a.total),
    departments: group((r) => r.departmentName),
    owners: group((r) => r.owner || 'Unassigned'),
  };
}
