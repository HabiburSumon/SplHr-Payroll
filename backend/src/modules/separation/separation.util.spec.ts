import { ExitCategory, SeparationStatus, monthRange } from '../../common/hr';
import { SepLite, buildSeparationAnalytics, monthsBetween } from './separation.util';

const sep = (o: Partial<SepLite>): SepLite => ({
  id: 'x', status: SeparationStatus.ACCEPTED, resignationDate: '2026-05-05', lastWorkingDate: '2026-06-04', category: ExitCategory.VOLUNTARY, reason: 'better_opportunity',
  department: 'Sales', joiningDate: '2024-01-10', criticalPosition: false, replacementRequired: true, exitInterviewCompleted: true, ...o,
});

describe('monthsBetween', () => {
  it('counts whole months of service', () => {
    expect(monthsBetween('2024-01-10', '2026-06-04')).toBe(28);
    expect(monthsBetween('2025-08-15', '2026-06-17')).toBe(10);
    expect(monthsBetween('2026-01-31', '2026-02-28')).toBe(1);
    expect(monthsBetween('2026-06-10', '2026-06-01')).toBe(0);
  });
});

describe('buildSeparationAnalytics', () => {
  const rows = [
    sep({ id: '1', criticalPosition: true }),
    sep({ id: '2', resignationDate: '2026-05-18', lastWorkingDate: '2026-06-17', category: ExitCategory.INVOLUNTARY, reason: 'personal_reason', department: 'HR', joiningDate: '2025-08-15', exitInterviewCompleted: false }),
    sep({ id: '3', resignationDate: '2026-02-01', lastWorkingDate: '2026-03-01', reason: 'better_opportunity', status: SeparationStatus.COMPLETED }),
    sep({ id: '4', status: SeparationStatus.WITHDRAWN }),
    sep({ id: '5', status: SeparationStatus.REJECTED }),
  ];
  const a = buildSeparationAnalytics(rows, monthRange('2026-06'), { start: 100, end: 96 });

  it('ignores withdrawn and rejected records', () => {
    expect(a.ytd.resignations).toBe(3);
  });
  it('summarises the month by resignation date and exits by last working date', () => {
    expect(a.month_summary).toMatchObject({ resignations: 0, exits: 2 });
    const may = buildSeparationAnalytics(rows, monthRange('2026-05'), { start: 100, end: 98 });
    expect(may.month_summary).toMatchObject({ resignations: 2, voluntary: 1, involuntary: 1 });
  });
  it('computes attrition against average headcount', () => {
    expect(a.ytd.exits).toBe(3);
    expect(a.ytd.attritionRatePct).toBe(3.1); // 3 / 98 x 100
    expect(a.ytd.voluntaryPct).toBe(66.7);
  });
  it('reports reasons, departments, early exits and exit interviews', () => {
    expect(a.reasons[0]).toMatchObject({ reason: 'better_opportunity', count: 2 });
    expect(a.departments.find((d) => d.department === 'Sales')?.resignations).toBe(2);
    expect(a.ytd.under12MonthsPct).toBe(33.3); // the 10-month employee
    expect(a.ytd.exitInterviewPct).toBe(66.7);
    expect(a.ytd.criticalPositionExits).toBe(1);
    expect(a.trend).toHaveLength(6);
    expect(a.trend[1]).toEqual({ month: '2026-02', resignations: 1, exits: 0 });
  });
});
