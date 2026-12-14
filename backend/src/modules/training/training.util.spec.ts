import { KPI_DEFAULTS, KpiValues } from '../organisation/settings.service';
import { coverageStatus, followUp, hoursStatus, knowledgeLabel, suggestEvaluation } from './training.util';

const S = { ...KPI_DEFAULTS } as KpiValues;

describe('training status helpers', () => {
  it('prorates the 24-hour annual target to the month (June = 12 hours expected)', () => {
    expect(hoursStatus(12, 24, 6)).toMatchObject({ light: 'green', label: 'On Track', expected: 12 });
    expect(hoursStatus(9, 24, 6)).toMatchObject({ light: 'yellow', label: 'Slightly Behind' });
    expect(hoursStatus(3, 24, 6)).toMatchObject({ light: 'red', label: 'Behind' });
    expect(hoursStatus(24, 24, 3)).toMatchObject({ light: 'green', label: 'Target Achieved' });
    expect(hoursStatus(0, 24, 1).expected).toBe(2);
  });
  it('bands department coverage like the HR sheet (100 good, 75 needs improvement, 44 critical)', () => {
    expect(coverageStatus(100, S).label).toBe('Good');
    expect(coverageStatus(75, S).label).toBe('Need Improvement');
    expect(coverageStatus(44.4, S).label).toBe('Critical');
    expect(coverageStatus(null, S).light).toBeNull();
  });
  it('suggests an evaluation from the knowledge test gain (55 to 76 = Good, 50 to 60 = Need Improvement)', () => {
    expect(suggestEvaluation(55, 76)).toBe('good');
    expect(suggestEvaluation(50, 60)).toBe('need_improvement');
    expect(suggestEvaluation(40, 80)).toBe('excellent');
    expect(suggestEvaluation(40, null)).toBeNull();
  });
  it('labels knowledge improvement and decides follow-up', () => {
    expect(knowledgeLabel(21, S)).toBe('Good');
    expect(knowledgeLabel(10, S)).toBe('Moderate');
    expect(knowledgeLabel(2, S)).toBe('Low');
    expect(followUp(null, 10, 90, S)).toBe(true);
    expect(followUp(null, 20, 88, S)).toBe(false);
    expect(followUp(null, 20, 70, S)).toBe(true);
    expect(followUp(false, 1, 10, S)).toBe(false);
  });
});
