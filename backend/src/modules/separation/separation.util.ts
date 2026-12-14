import { DateStr, ExitCategory, MonthRange, SeparationStatus, addMonths, avg, inRange, pct, round } from '../../common/hr';

export interface SepLite {
  id: string;
  status: SeparationStatus;
  resignationDate: DateStr;
  lastWorkingDate: DateStr;
  category: ExitCategory;
  reason: string;
  department: string;
  joiningDate: DateStr;
  criticalPosition: boolean;
  replacementRequired: boolean;
  exitInterviewCompleted: boolean;
}

export const COUNTED = [SeparationStatus.SUBMITTED, SeparationStatus.ACCEPTED, SeparationStatus.COMPLETED];
const LEFT = [SeparationStatus.ACCEPTED, SeparationStatus.COMPLETED];

/** Whole months of service (e.g. 2024-01-10 to 2026-06-04 = 28). */
export function monthsBetween(from: DateStr, to: DateStr): number {
  if (to < from) return 0;
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (addMonths(from, m) > to) m--;
  return Math.max(0, m);
}

const tally = <T>(items: T[], keyOf: (x: T) => string) => {
  const m = new Map<string, T[]>();
  items.forEach((x) => m.set(keyOf(x), [...(m.get(keyOf(x)) ?? []), x]));
  return m;
};

/**
 * Attrition analytics. `headcount.start` is staff on 1 January, `headcount.end` is staff at month end;
 * attrition = exits year-to-date / average headcount x 100.
 */
export function buildSeparationAnalytics(rows: SepLite[], range: MonthRange, headcount: { start: number; end: number }) {
  const ytd = { from: `${range.month.slice(0, 4)}-01-01`, to: range.to };
  const counted = rows.filter((r) => COUNTED.includes(r.status));
  const resignMonth = counted.filter((r) => inRange(r.resignationDate, range));
  const resignYtd = counted.filter((r) => inRange(r.resignationDate, ytd));
  const exitsMonth = counted.filter((r) => LEFT.includes(r.status) && inRange(r.lastWorkingDate, range));
  const exitsYtd = counted.filter((r) => LEFT.includes(r.status) && inRange(r.lastWorkingDate, ytd));
  const avgHeadcount = (headcount.start + headcount.end) / 2;
  const service = exitsYtd.map((r) => monthsBetween(r.joiningDate, r.lastWorkingDate));

  const reasons = [...tally(resignYtd, (r) => r.reason).entries()]
    .map(([reason, xs]) => ({ reason, count: xs.length, pct: pct(xs.length, resignYtd.length) }))
    .sort((a, b) => b.count - a.count);
  const departments = [...tally(resignYtd, (r) => r.department).entries()]
    .map(([department, xs]) => ({
      department,
      resignations: xs.length,
      voluntary: xs.filter((x) => x.category === ExitCategory.VOLUNTARY).length,
      involuntary: xs.filter((x) => x.category === ExitCategory.INVOLUNTARY).length,
      critical: xs.filter((x) => x.criticalPosition).length,
      avgServiceMonths: avg(xs.map((x) => monthsBetween(x.joiningDate, x.lastWorkingDate))),
    }))
    .sort((a, b) => b.resignations - a.resignations);

  const trend = Array.from({ length: Number(range.month.slice(5)) }, (_, i) => {
    const m = `${range.month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
    return {
      month: m,
      resignations: counted.filter((r) => r.resignationDate.startsWith(m)).length,
      exits: counted.filter((r) => LEFT.includes(r.status) && r.lastWorkingDate.startsWith(m)).length,
    };
  });

  return {
    month: range.month,
    month_summary: {
      resignations: resignMonth.length,
      exits: exitsMonth.length,
      voluntary: resignMonth.filter((r) => r.category === ExitCategory.VOLUNTARY).length,
      involuntary: resignMonth.filter((r) => r.category === ExitCategory.INVOLUNTARY).length,
    },
    ytd: {
      resignations: resignYtd.length,
      exits: exitsYtd.length,
      voluntaryPct: pct(resignYtd.filter((r) => r.category === ExitCategory.VOLUNTARY).length, resignYtd.length),
      avgHeadcount: round(avgHeadcount, 1),
      attritionRatePct: avgHeadcount > 0 ? round((exitsYtd.length / avgHeadcount) * 100, 1) : null,
      avgServiceMonths: avg(service),
      under12MonthsPct: pct(service.filter((m) => m < 12).length, service.length),
      criticalPositionExits: exitsYtd.filter((r) => r.criticalPosition).length,
      replacementRequired: exitsYtd.filter((r) => r.replacementRequired).length,
      exitInterviewPct: pct(exitsYtd.filter((r) => r.exitInterviewCompleted).length, exitsYtd.length),
    },
    reasons,
    departments,
    trend,
  };
}
