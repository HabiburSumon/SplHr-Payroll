import { ProbationStatus, monthRange } from '../../common/hr';
import { KPI_DEFAULTS, KpiValues } from '../organisation/settings.service';
import { ProbLite, buildProbationDashboard, displayStatus, dueOutcome, evaluationState } from './probation.util';

const S = { ...KPI_DEFAULTS } as KpiValues;
const rec = (o: Partial<ProbLite>): ProbLite => ({
  id: 'p', employeeId: 'e', employeeNo: 'E-1', name: 'A', department: 'Sales', designation: 'TM', manager: 'Boss', startDate: '2026-01-10', endDate: '2026-07-09',
  status: ProbationStatus.UNDER_PROBATION, evaluationReceivedAt: null, extensions: [], closedOn: null, ...o,
});

describe('evaluationState / displayStatus', () => {
  const base = { status: ProbationStatus.UNDER_PROBATION, endDate: '2026-07-09', evaluationReceivedAt: null as string | null };
  it('is not due long before the end, pending inside the 15-day window, overdue after', () => {
    expect(evaluationState(base, '2026-06-01', 15)).toBe('not_due');
    expect(evaluationState(base, '2026-06-25', 15)).toBe('pending');
    expect(evaluationState(base, '2026-07-09', 15)).toBe('pending');
    expect(evaluationState(base, '2026-07-10', 15)).toBe('overdue');
  });
  it('is received once the form arrives and closed when the episode ended', () => {
    expect(evaluationState({ ...base, evaluationReceivedAt: '2026-06-20' }, '2026-07-20', 15)).toBe('received');
    expect(evaluationState({ ...base, status: ProbationStatus.CONFIRMED }, '2026-07-20', 15)).toBe('closed');
  });
  it('shows Evaluation Pending only for active records', () => {
    expect(displayStatus(ProbationStatus.UNDER_PROBATION, 'pending')).toBe('evaluation_pending');
    expect(displayStatus(ProbationStatus.EXTENDED, 'overdue')).toBe('evaluation_pending');
    expect(displayStatus(ProbationStatus.UNDER_PROBATION, 'not_due')).toBe('under_probation');
    expect(displayStatus(ProbationStatus.CONFIRMED, 'closed')).toBe('confirmed');
  });
});

describe('dueOutcome', () => {
  const july = { from: '2026-07-01', to: '2026-07-31' };
  it('classifies a cycle ending in the month', () => {
    expect(dueOutcome(rec({ status: ProbationStatus.CONFIRMED }), july)).toBe('confirmed');
    expect(dueOutcome(rec({}), july)).toBe('pending');
    expect(dueOutcome(rec({ status: ProbationStatus.TERMINATED }), july)).toBe('terminated');
    expect(dueOutcome(rec({ endDate: '2026-09-09' }), july)).toBeNull();
  });
  it('counts the first cycle of an extended probation as extended in its own month, and the final cycle later', () => {
    const r = rec({ status: ProbationStatus.CONFIRMED, endDate: '2026-10-09', extensions: [{ fromEnd: '2026-07-09', toEnd: '2026-10-09', months: 3, reason: 'x', decidedOn: '2026-07-05', decidedBy: null }] });
    expect(dueOutcome(r, july)).toBe('extended');
    expect(dueOutcome(r, { from: '2026-10-01', to: '2026-10-31' })).toBe('confirmed');
  });
});

describe('buildProbationDashboard (July 2026)', () => {
  const rows = [
    rec({ id: '1', status: ProbationStatus.CONFIRMED, closedOn: '2026-07-05', evaluationReceivedAt: '2026-07-01' }),
    rec({ id: '2', name: 'B', department: 'HR', manager: 'GM-HR', endDate: '2026-10-14', extensions: [{ fromEnd: '2026-07-14', toEnd: '2026-10-14', months: 3, reason: 'PIP', decidedOn: '2026-07-10', decidedBy: null }], status: ProbationStatus.EXTENDED }),
    rec({ id: '3', name: 'C', department: 'IT', manager: 'Head IT', endDate: '2026-07-20' }),
    rec({ id: '4', name: 'D', department: 'IT', manager: 'Head IT', endDate: '2026-07-25' }),
    rec({ id: '5', name: 'E', department: 'Sales', status: ProbationStatus.RESIGNED, closedOn: '2026-07-12', endDate: '2026-08-20' }),
  ];
  const d = buildProbationDashboard(rows, monthRange('2026-07'), '2026-08-05', S);
  const k = Object.fromEntries(d.kpis.map((x) => [x.key, x]));

  it('computes the confirmation rate (confirmed / due x 100) against the 85% target', () => {
    expect(k.due.actual).toBe(4); // 1, 2, 3, 4 end in July
    expect(k.confirmed.actual).toBe(25);
    expect(k.confirmed.detail).toBe('1 of 4');
    expect(k.confirmed.light).toBe('red');
  });
  it('counts extensions, delayed evaluations, resignations', () => {
    expect(k.extensions.actual).toBe(1);
    expect(k.delayedEvaluations.actual).toBe(2); // C and D have no form and ended before 31 July
    expect(k.resigned.actual).toBe(1);
    expect(k.terminated.actual).toBe(0);
  });
  it('analyses departments and managers', () => {
    const it = d.departments.find((x) => x.department === 'IT')!;
    expect(it).toMatchObject({ due: 2, confirmed: 0, pending: 2, confirmationRatePct: 0 });
    expect(it.note).toBe('Manager follow-up needed');
    expect(d.managers[0]).toMatchObject({ manager: 'Head IT', overdue: 2 });
    expect(d.insights.managersDelayingRepeatedly).toEqual(['Head IT']);
    expect(d.insights.maxExtensionsDepartment).toEqual({ name: 'HR', count: 1 });
  });
  it('raises the high-risk indicators', () => {
    const r = Object.fromEntries(d.risks.map((x) => [x.indicator, x.triggered]));
    expect(r['Delayed confirmation process']).toBe(true);
    expect(r['Missing evaluation forms']).toBe(true);
    expect(r['High probation extension rate']).toBe(true); // 1 of 4 due = 25% > 20%
  });
});
