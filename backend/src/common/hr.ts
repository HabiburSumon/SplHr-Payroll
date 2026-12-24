/** Shared HR vocabulary and pure date/KPI helpers (unit-tested). Terms mirror the HR team's trackers. */

export enum RequisitionStatus {
  OPEN = 'open',
  PIPELINE = 'pipeline',
  OFFER_SENT = 'offer_sent',
  JOINED = 'joined',
  CLOSED = 'closed',
  HOLD = 'hold',
  CANCELLED = 'cancelled',
}
/** Still being worked on (counts for aging and open-position KPIs). */
export const OPEN_STATUSES = [RequisitionStatus.OPEN, RequisitionStatus.PIPELINE, RequisitionStatus.OFFER_SENT, RequisitionStatus.HOLD];

export enum RecruitmentSource {
  BDJOBS = 'bdjobs',
  LINKEDIN = 'linkedin',
  REFERRAL = 'referral',
  INTERNAL_REFERENCE = 'internal_reference',
  AGENCY = 'agency',
  OTHER = 'other',
}

export enum DelayReason {
  SALARY_MISMATCH = 'salary_mismatch',
  CANDIDATE_UNAVAILABLE = 'candidate_unavailable',
  SLOW_INTERVIEW_PANEL = 'slow_interview_panel',
  SKILL_SHORTAGE = 'skill_shortage',
  BUDGET_PENDING = 'budget_pending',
  DELAYED_APPROVAL = 'delayed_approval',
  OTHER = 'other',
}

export enum OfferDecision {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
}

export enum ProbationStatus {
  UNDER_PROBATION = 'under_probation',
  EXTENDED = 'extended',
  CONFIRMED = 'confirmed',
  TERMINATED = 'terminated',
  RESIGNED = 'resigned',
}
export const ACTIVE_PROBATION = [ProbationStatus.UNDER_PROBATION, ProbationStatus.EXTENDED];

export enum ProbationDecision {
  CONFIRM = 'confirm',
  EXTEND = 'extend',
  TERMINATE = 'terminate',
}

export enum TrainingCategory {
  COMPLIANCE = 'compliance',
  TECHNICAL = 'technical',
  LEADERSHIP = 'leadership',
  SOFT_SKILLS = 'soft_skills',
  SAFETY = 'safety',
  ERP_HRIS = 'erp_hris',
  OTHER = 'other',
}
export enum TrainingSource {
  INTERNAL = 'internal',
  EXTERNAL = 'external',
}
export enum TrainingNature {
  MANDATORY = 'mandatory',
  DEVELOPMENT = 'development',
}
export enum TrainingStatus {
  PLANNED = 'planned',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}
export enum Attendance {
  PRESENT = 'present',
  ABSENT = 'absent',
}
export enum TrainingEvaluation {
  EXCELLENT = 'excellent',
  GOOD = 'good',
  AVERAGE = 'average',
  NEED_IMPROVEMENT = 'need_improvement',
}

export enum SeparationStatus {
  SUBMITTED = 'submitted',
  ACCEPTED = 'accepted',
  COMPLETED = 'completed',
  WITHDRAWN = 'withdrawn',
  REJECTED = 'rejected',
}
export enum ExitCategory {
  VOLUNTARY = 'voluntary',
  INVOLUNTARY = 'involuntary',
}
export enum LeavingReason {
  BETTER_OPPORTUNITY = 'better_opportunity',
  PERSONAL = 'personal_reason',
  HIGHER_STUDIES = 'higher_studies',
  RELOCATION = 'relocation',
  HEALTH = 'health',
  SALARY = 'salary_concern',
  CAREER_GROWTH = 'career_growth',
  MANAGER_CULTURE = 'manager_or_culture',
  PERFORMANCE = 'performance',
  MISCONDUCT = 'misconduct',
  CONTRACT_END = 'contract_end',
  RETIREMENT = 'retirement',
  TERMINATED_PROBATION = 'terminated_during_probation',
  OTHER = 'other',
}

export enum LeaveType {
  ANNUAL = 'annual',
  CASUAL = 'casual',
  SICK = 'sick',
  MATERNITY = 'maternity',
  PATERNITY = 'paternity',
  MARRIAGE = 'marriage',
  BEREAVEMENT = 'bereavement',
  COMPENSATORY = 'compensatory',
  UNPAID = 'unpaid',
  STUDY = 'study',
  OTHER = 'other',
}

export enum LeaveStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
}

export enum AttendanceStatus {
  PRESENT = 'present',
  ABSENT = 'absent',
  LATE = 'late',
  HALF_DAY = 'half_day',
  ON_LEAVE = 'on_leave',
  HOLIDAY = 'holiday',
  WEEKEND = 'weekend',
}

export enum AttendanceSource {
  MANUAL = 'manual',
  WEB = 'web',
  BIOMETRIC = 'biometric',
}

export enum CorrectionKind {
  CORRECTION = 'correction',
  OFFICIAL_DUTY = 'official_duty',
  PERMISSION = 'permission',
}

export enum ApprovalStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

export enum HolidayType {
  NATIONAL = 'national',
  FESTIVAL = 'festival',
  COMPANY = 'company',
}

export enum AccrualMethod {
  ANNUAL_UPFRONT = 'annual_upfront',
  MONTHLY = 'monthly',
}

export type Light = 'green' | 'yellow' | 'red';

// ------------------------------------------------------------------ dates
/** Dates are plain YYYY-MM-DD strings everywhere (no timezone drift). */
export type DateStr = string;

export function toDate(s: DateStr): Date {
  return new Date(`${s}T00:00:00Z`);
}
export function fmt(d: Date): DateStr {
  return d.toISOString().slice(0, 10);
}
export function today(): DateStr {
  return fmt(new Date());
}
/** Current local wall-clock date (YYYY-MM-DD) and 24-hour time (HH:MM:SS) in the configured app timezone (default Asia/Dhaka, UTC+6). */
export function localDateTime(now: Date = new Date(), timeZone: string = process.env.APP_TIMEZONE || 'Asia/Dhaka'): { date: DateStr; time: string } {
  const safeTz = (() => {
    try {
      Intl.DateTimeFormat('en-CA', { timeZone });
      return timeZone;
    } catch {
      return 'Asia/Dhaka';
    }
  })();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return {
    date: `${pick('year')}-${pick('month')}-${pick('day')}`,
    time: `${pick('hour')}:${pick('minute')}:${pick('second')}`,
  };
}
export function daysBetween(from: DateStr, to: DateStr): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);
}
/** Add whole calendar months, clamping to month end (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(s: DateStr, months: number): DateStr {
  const d = toDate(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return fmt(d);
}
export function addDays(s: DateStr, days: number): DateStr {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}
/** Probation of N months starting on `start` ends the day before the same date N months later (10 Jan + 6m -> 9 Jul). */
export function probationEnd(start: DateStr, months: number): DateStr {
  return addDays(addMonths(start, months), -1);
}

export interface MonthRange {
  month: string; // YYYY-MM
  from: DateStr;
  to: DateStr;
}
export function monthRange(month?: string): MonthRange {
  const m = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : today().slice(0, 7);
  const [y, mo] = m.split('-').map(Number);
  const to = fmt(new Date(Date.UTC(y, mo, 0)));
  return { month: m, from: `${m}-01`, to };
}
export const inRange = (d: DateStr | null | undefined, r: { from: DateStr; to: DateStr }) => !!d && d >= r.from && d <= r.to;

/** "2 Years 5 Months", "9 Months", "12 Days" (HR's wording for length of service). */
export function lengthOfService(joining: DateStr, end: DateStr): string {
  if (end < joining) return '0 Days';
  let months = (toDate(end).getUTCFullYear() - toDate(joining).getUTCFullYear()) * 12 + (toDate(end).getUTCMonth() - toDate(joining).getUTCMonth());
  if (addMonths(joining, months) > end) months--;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0 && rem === 0) return `${daysBetween(joining, end)} Days`;
  return [years ? `${years} Year${years > 1 ? 's' : ''}` : '', rem ? `${rem} Month${rem > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ');
}

// -------------------------------------------------------------------- math
export const round = (n: number, dp = 1) => Math.round(n * 10 ** dp) / 10 ** dp;
export const pct = (num: number, den: number): number | null => (den > 0 ? round((num / den) * 100, 1) : null);
export const avg = (xs: number[]): number | null => (xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length, 1) : null);

/** HR's colour guide: green = KPI achieved, yellow = slight delay/concern, red = immediate attention. */
export function higherIsBetter(actual: number | null, target: number, warnAt: number): Light | null {
  if (actual === null) return null;
  return actual >= target ? 'green' : actual >= warnAt ? 'yellow' : 'red';
}
export function lowerIsBetter(actual: number | null, target: number, warnAt: number): Light | null {
  if (actual === null) return null;
  return actual <= target ? 'green' : actual <= warnAt ? 'yellow' : 'red';
}
