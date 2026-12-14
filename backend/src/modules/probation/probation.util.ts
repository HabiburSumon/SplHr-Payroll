import {
  ACTIVE_PROBATION, DateStr, Light, MonthRange, ProbationStatus,
  daysBetween, higherIsBetter, inRange, pct, today as todayFn,
} from '../../common/hr';
import { KpiValues } from '../organisation/settings.service';
import { ProbationExtension } from './probation.entity';

export type EvaluationState = 'received' | 'not_due' | 'pending' | 'overdue' | 'closed';

/**
 * "Evaluation Pending" = the manager's feedback has not arrived and the probation end is near (or past).
 * "Overdue" is the HR sheet's *Delayed evaluation*: probation already ended and still no form.
 */
export function evaluationState(
  r: { status: ProbationStatus; endDate: DateStr; evaluationReceivedAt: DateStr | null },
  on: DateStr,
  leadDays: number,
): EvaluationState {
  if (!ACTIVE_PROBATION.includes(r.status)) return 'closed';
  if (r.evaluationReceivedAt && r.evaluationReceivedAt <= on) return 'received';
  if (r.endDate < on) return 'overdue';
  return daysBetween(on, r.endDate) <= leadDays ? 'pending' : 'not_due';
}

export type DisplayStatus = 'under_probation' | 'evaluation_pending' | 'confirmed' | 'extended' | 'terminated' | 'resigned';
export const DISPLAY_LABEL: Record<DisplayStatus, string> = {
  under_probation: 'Under Probation',
  evaluation_pending: 'Evaluation Pending',
  confirmed: 'Confirmed',
  extended: 'Extended',
  terminated: 'Terminated',
  resigned: 'Resigned During Probation',
};
export function displayStatus(status: ProbationStatus, state: EvaluationState): DisplayStatus {
  if ((status === ProbationStatus.UNDER_PROBATION || status === ProbationStatus.EXTENDED) && (state === 'pending' || state === 'overdue')) return 'evaluation_pending';
  return status as DisplayStatus;
}

export interface ProbLite {
  id: string;
  employeeId: string;
  employeeNo: string;
  name: string;
  department: string;
  designation: string;
  manager: string;
  startDate: DateStr;
  endDate: DateStr;
  status: ProbationStatus;
  evaluationReceivedAt: DateStr | null;
  extensions: ProbationExtension[];
  closedOn: DateStr | null;
}

type Outcome = 'confirmed' | 'extended' | 'terminated' | 'resigned' | 'pending';

/** Which probation cycles of this record end inside the range, and how that cycle turned out. */
export function dueOutcome(r: ProbLite, range: { from: DateStr; to: DateStr }): Outcome | null {
  if (r.extensions.some((e) => inRange(e.fromEnd, range))) return 'extended';
  if (!inRange(r.endDate, range)) return null;
  switch (r.status) {
    case ProbationStatus.CONFIRMED: return 'confirmed';
    case ProbationStatus.TERMINATED: return 'terminated';
    case ProbationStatus.RESIGNED: return 'resigned';
    default: return 'pending';
  }
}

const light3 = (n: number, yellowMax: number): Light => (n === 0 ? 'green' : n <= yellowMax ? 'yellow' : 'red');

export function buildProbationDashboard(rows: ProbLite[], range: MonthRange, todayStr: DateStr, s: KpiValues) {
  const asOf = range.to < todayStr ? range.to : todayStr;
  const lead = s['probation.evaluationLeadDays'];
  const target = s['probation.confirmationRatePct'];

  const under = rows.filter((r) => r.startDate <= asOf && (!r.closedOn || r.closedOn > asOf));
  const dueRows = rows.map((r) => ({ r, outcome: dueOutcome(r, range) })).filter((x): x is { r: ProbLite; outcome: Outcome } => x.outcome !== null);
  const count = (o: Outcome) => dueRows.filter((x) => x.outcome === o).length;
  const confirmed = count('confirmed');
  const extendedDue = count('extended');
  const rate = pct(confirmed, dueRows.length);
  const extensionsMade = rows.flatMap((r) => r.extensions).filter((e) => inRange(e.decidedOn, range)).length;
  const delayed = under.filter((r) => evaluationState({ ...r, evaluationReceivedAt: r.evaluationReceivedAt }, asOf, lead) === 'overdue');
  const missingForms = under.filter((r) => ['pending', 'overdue'].includes(evaluationState(r, asOf, lead)));
  const resigned = rows.filter((r) => r.status === ProbationStatus.RESIGNED && inRange(r.closedOn, range)).length;
  const terminated = rows.filter((r) => r.status === ProbationStatus.TERMINATED && inRange(r.closedOn, range)).length;

  const rateLight = higherIsBetter(rate, target, target - 15);
  const extRate = pct(extendedDue, dueRows.length);
  const lbl = (l: Light | null) => (l === 'green' ? 'Achieved' : l === 'yellow' ? 'Need Improvement' : l === 'red' ? 'Attention Required' : '—');
  const rel = (n: number, limitPct: number): Light | null => {
    const base = under.length || 1;
    const p = (n / base) * 100;
    return n === 0 || p <= limitPct ? 'green' : p <= limitPct * 2 ? 'yellow' : 'red';
  };

  const kpis = [
    { key: 'underProbation', item: 'Employees Under Probation', target: '—', actual: under.length, light: null as Light | null, label: '—' },
    { key: 'due', item: 'Employees Due for Confirmation', target: '—', actual: dueRows.length, light: null, label: '—' },
    { key: 'confirmed', item: 'Employees Confirmed', target: `> ${target}%`, actual: rate, unit: '%', detail: `${confirmed} of ${dueRows.length}`, light: rateLight, label: lbl(rateLight) },
    { key: 'extensions', item: 'Probation Extensions', target: 'Minimum', actual: extensionsMade, light: extRate === null ? null : rel(extendedDue, s['probation.extensionRiskPct']) , label: lbl(extRate === null ? null : rel(extendedDue, s['probation.extensionRiskPct'])) },
    { key: 'delayedEvaluations', item: 'Delayed Evaluations', target: '0 Target', actual: delayed.length, light: light3(delayed.length, 2), label: lbl(light3(delayed.length, 2)) },
    { key: 'resigned', item: 'Resigned During Probation', target: 'Minimum', actual: resigned, light: rel(resigned, s['probation.resignRiskPct']), label: lbl(rel(resigned, s['probation.resignRiskPct'])) },
    { key: 'terminated', item: 'Terminations During Probation', target: 'Minimum', actual: terminated, light: rel(terminated, s['probation.terminationRiskPct']), label: lbl(rel(terminated, s['probation.terminationRiskPct'])) },
  ];

  // ---- department-wise analysis
  const deptNames = [...new Set(rows.map((r) => r.department))].sort();
  const departments = deptNames.map((name) => {
    const inDept = under.filter((r) => r.department === name);
    const due = dueRows.filter((x) => x.r.department === name);
    const c = due.filter((x) => x.outcome === 'confirmed').length;
    const e = due.filter((x) => x.outcome === 'extended').length;
    const p = due.filter((x) => x.outcome === 'pending').length;
    const rt = pct(c, due.length);
    const l = higherIsBetter(rt, target, target - 15);
    return {
      department: name, underProbation: inDept.length, due: due.length, confirmed: c, extended: e, pending: p, confirmationRatePct: rt, light: l,
      note: due.length === 0 ? '' : p > 0 ? 'Manager follow-up needed' : rt !== null && rt < target ? 'Below confirmation target' : 'On target',
    };
  }).filter((d) => d.underProbation + d.due > 0);

  // ---- evaluation pending list (manager follow-up)
  const pendingList = under
    .map((r) => ({ r, st: evaluationState(r, asOf, lead) }))
    .filter((x) => x.st === 'pending' || x.st === 'overdue')
    .map(({ r, st }) => ({ id: r.id, employeeNo: r.employeeNo, name: r.name, department: r.department, manager: r.manager, endDate: r.endDate, state: st, daysToEnd: daysBetween(asOf, r.endDate) }))
    .sort((a, b) => a.daysToEnd - b.daysToEnd);

  // ---- managers
  const mgrNames = [...new Set(rows.map((r) => r.manager))];
  const managers = mgrNames.map((m) => {
    const mine = rows.filter((r) => r.manager === m);
    const act = under.filter((r) => r.manager === m);
    const overdue = act.filter((r) => evaluationState(r, asOf, lead) === 'overdue').length;
    const pending = act.filter((r) => evaluationState(r, asOf, lead) === 'pending').length;
    const late = mine.filter((r) => r.evaluationReceivedAt && r.evaluationReceivedAt > r.endDate).length;
    return { manager: m, activeProbations: act.length, overdue, pending, lateSubmissions: late };
  }).filter((m) => m.overdue + m.pending + m.lateSubmissions > 0).sort((a, b) => b.overdue + b.lateSubmissions - (a.overdue + a.lateSubmissions));

  // ---- extension & termination analysis (year to date)
  const ytd = { from: `${range.month.slice(0, 4)}-01-01`, to: range.to };
  const extensionRows = rows.flatMap((r) => r.extensions.filter((e) => inRange(e.decidedOn, ytd)).map((e) => ({ id: r.id, employeeNo: r.employeeNo, name: r.name, department: r.department, manager: r.manager, months: e.months, reason: e.reason, decidedOn: e.decidedOn })));
  const exitRows = rows.filter((r) => (r.status === ProbationStatus.TERMINATED || r.status === ProbationStatus.RESIGNED) && inRange(r.closedOn, ytd))
    .map((r) => ({ id: r.id, employeeNo: r.employeeNo, name: r.name, department: r.department, manager: r.manager, outcome: r.status, closedOn: r.closedOn }));
  const extByDept = new Map<string, number>();
  extensionRows.forEach((e) => extByDept.set(e.department, (extByDept.get(e.department) ?? 0) + 1));
  const top = [...extByDept.entries()].sort((a, b) => b[1] - a[1])[0];

  const risks = [
    { indicator: 'High probation extension rate', meaning: 'Weak hiring quality', triggered: extRate !== null && extRate > s['probation.extensionRiskPct'], value: extRate, threshold: `> ${s['probation.extensionRiskPct']}% of due` },
    { indicator: 'Delayed confirmation process', meaning: 'Poor manager accountability', triggered: delayed.length > 0, value: delayed.length, threshold: '> 0 overdue evaluations' },
    { indicator: 'Frequent resignation during probation', meaning: 'Onboarding/culture issue', triggered: pct(resigned, under.length || 1)! > s['probation.resignRiskPct'] && resigned > 0, value: resigned, threshold: `> ${s['probation.resignRiskPct']}% of employees on probation` },
    { indicator: 'High termination during probation', meaning: 'Wrong hiring decisions', triggered: pct(terminated, under.length || 1)! > s['probation.terminationRiskPct'] && terminated > 0, value: terminated, threshold: `> ${s['probation.terminationRiskPct']}% of employees on probation` },
    { indicator: 'Missing evaluation forms', meaning: 'HR process weakness', triggered: missingForms.length > 0, value: missingForms.length, threshold: '> 0 forms missing near or after probation end' },
  ];

  return {
    month: range.month,
    asOf,
    kpis,
    departments,
    pendingEvaluations: pendingList,
    managers,
    extensions: extensionRows,
    exits: exitRows,
    risks,
    insights: {
      maxExtensionsDepartment: top ? { name: top[0], count: top[1] } : null,
      evaluationsOnTimePct: pct(rows.filter((r) => r.evaluationReceivedAt && r.evaluationReceivedAt <= r.endDate).length, rows.filter((r) => r.evaluationReceivedAt).length),
      managersDelayingRepeatedly: managers.filter((m) => m.overdue + m.lateSubmissions >= 2).map((m) => m.manager),
    },
  };
}

export const todayStr = todayFn;
