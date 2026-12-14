import { Light, TrainingEvaluation, higherIsBetter, round } from '../../common/hr';
import { KpiValues } from '../organisation/settings.service';

/** Where an employee stands against the yearly hour target, prorated to the month being reviewed. */
export function hoursStatus(ytdHours: number, annualTarget: number, monthNo: number): { light: Light; label: string; expected: number } {
  const expected = round((annualTarget * monthNo) / 12, 1);
  if (ytdHours >= annualTarget) return { light: 'green', label: 'Target Achieved', expected };
  if (ytdHours >= expected) return { light: 'green', label: 'On Track', expected };
  if (ytdHours >= expected * 0.7) return { light: 'yellow', label: 'Slightly Behind', expected };
  return { light: 'red', label: 'Behind', expected };
}

/** HR's department coverage bands: Good / Need Improvement / Critical. */
export function coverageStatus(coveragePct: number | null, s: KpiValues): { light: Light | null; label: string } {
  if (coveragePct === null) return { light: null, label: '—' };
  if (coveragePct >= s['training.coverageGoodPct']) return { light: 'green', label: 'Good' };
  if (coveragePct >= s['training.coverageWarnPct']) return { light: 'yellow', label: 'Need Improvement' };
  return { light: 'red', label: 'Critical' };
}

/** Suggested rating from the pre/post knowledge test (the trainer can overrule it). */
export function suggestEvaluation(pre: number | null | undefined, post: number | null | undefined): TrainingEvaluation | null {
  if (pre === null || pre === undefined || post === null || post === undefined) return null;
  const gain = post - pre;
  if (gain >= 30) return TrainingEvaluation.EXCELLENT;
  if (gain >= 15) return TrainingEvaluation.GOOD;
  return TrainingEvaluation.NEED_IMPROVEMENT;
}

export function knowledgeLabel(avgGain: number | null, s: KpiValues): string {
  if (avgGain === null) return '—';
  return avgGain >= s['training.gainGood'] ? 'Good' : avgGain >= s['training.gainModerate'] ? 'Moderate' : 'Low';
}

/** Follow-up is needed when learning was weak or participants were unhappy. A trainer's explicit choice always wins. */
export function followUp(explicit: boolean | null, avgGain: number | null, avgFeedback: number | null, s: KpiValues): boolean {
  if (explicit !== null) return explicit;
  return (avgGain !== null && avgGain < s['training.gainGood']) || (avgFeedback !== null && avgFeedback < s['training.feedbackTargetPct']);
}

export const feedbackLight = (v: number | null, s: KpiValues) => higherIsBetter(v, s['training.feedbackTargetPct'], s['training.feedbackTargetPct'] - 10);
