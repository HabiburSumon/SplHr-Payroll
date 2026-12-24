export const fullName = (e: { firstName: string; lastName?: string | null }) => `${e.firstName} ${e.lastName ?? ''}`.trim();

export const LABELS: Record<string, string> = {
  permanent: 'Permanent',
  probation: 'Probation',
  contractual: 'Contractual',
  part_time: 'Part-time',
  intern: 'Intern',
  active: 'Active',
  on_notice: 'On notice',
  separated: 'Separated',
  inactive: 'Inactive',
  male: 'Male',
  female: 'Female',
  other: 'Other',
  single: 'Single',
  married: 'Married',
  own: 'Own record',
  team: 'Own team',
  department: 'Own department',
  all: 'Everyone',
};
Object.assign(LABELS, {
  // recruitment
  open: 'Open', pipeline: 'Pipeline', offer_sent: 'Offer Sent', joined: 'Joined', closed: 'Closed', hold: 'Hold', cancelled: 'Cancelled',
  bdjobs: 'Bdjobs', linkedin: 'LinkedIn', referral: 'Referral', internal_reference: 'Internal Reference', agency: 'Agencies', unspecified: 'Not specified',
  salary_mismatch: 'Salary mismatch', candidate_unavailable: 'Candidate unavailable', slow_interview_panel: 'Slow interview panel', skill_shortage: 'Skill shortage',
  budget_pending: 'Budget pending', delayed_approval: 'Delayed approval', accepted: 'Accepted', rejected: 'Rejected', pending: 'Pending',
  // probation
  under_probation: 'Under Probation', evaluation_pending: 'Evaluation Pending', confirmed: 'Confirmed', extended: 'Extended', terminated: 'Terminated', resigned: 'Resigned During Probation',
  // training
  compliance: 'Compliance', technical: 'Technical', leadership: 'Leadership Development', soft_skills: 'Soft Skills', safety: 'Safety', erp_hris: 'ERP/HRIS',
  internal: 'Internal', external: 'External', mandatory: 'Mandatory', development: 'Development', planned: 'Planned', present: 'Present', absent: 'Absent',
  excellent: 'Excellent', good: 'Good', average: 'Average', need_improvement: 'Need Improvement',
  // separation
  submitted: 'Submitted', completed: 'Completed', withdrawn: 'Withdrawn', voluntary: 'Voluntary', involuntary: 'InVoluntary',
  better_opportunity: 'Better Opportunity', personal_reason: 'Personal Reason', higher_studies: 'Higher Studies', relocation: 'Relocation', health: 'Health',
  salary_concern: 'Salary Concern', career_growth: 'Career Growth', manager_or_culture: 'Manager / Culture', performance: 'Performance', misconduct: 'Misconduct',
  contract_end: 'Contract End', retirement: 'Retirement', terminated_during_probation: 'Terminated During Probation',
  // leave & attendance
  annual: 'Annual Leave', casual: 'Casual Leave', sick: 'Sick Leave', maternity: 'Maternity Leave', paternity: 'Paternity Leave',
  marriage: 'Marriage Leave', bereavement: 'Bereavement Leave', compensatory: 'Compensatory Off', unpaid: 'Leave Without Pay', study: 'Study Leave',
  approved: 'Approved',
  late: 'Late', half_day: 'Half Day', on_leave: 'On Leave', holiday: 'Holiday', weekend: 'Weekend',
  manual: 'Manual', web: 'Web Check-in', biometric: 'Biometric / RFID',
  correction: 'Time Correction', official_duty: 'Official Duty', permission: 'Permission / Exemption',
  national: 'National Holiday', festival: 'Festival Holiday', company: 'Company Holiday',
  annual_upfront: 'Annual Upfront', monthly: 'Monthly Accrual',
  first_half: 'First Half', second_half: 'Second Half',
  weekday: 'Weekday',
  // payroll
  draft: 'Draft', under_review: 'Under Review', paid: 'Paid', locked: 'Locked',
  bank_transfer: 'Bank Transfer', cash: 'Cash', cheque: 'Cheque', mobile_banking: 'Mobile Banking',
  earning: 'Earning', deduction: 'Deduction', fixed: 'Fixed', percentage: 'Percentage',
  final_settlement: 'Final Settlement',
});
export const label = (v: string | null | undefined) => (v ? (LABELS[v] ?? v) : '—');

/** Dates arrive as YYYY-MM-DD (no timezone) or ISO timestamps. */
export function formatDate(v: string | null | undefined): string {
  if (!v) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const FIELD_LABELS: Record<string, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  dateOfBirth: 'Date of birth',
  gender: 'Gender',
  bloodGroup: 'Blood group',
  religion: 'Religion',
  maritalStatus: 'Marital status',
  spouseName: 'Spouse name',
  personalEmail: 'Personal email',
  workEmail: 'Work email',
  phone: 'Phone',
  presentAddress: 'Present address',
  permanentAddress: 'Permanent address',
  tin: 'TIN',
  bankName: 'Bank',
  bankBranch: 'Branch',
  bankAccountName: 'Account name',
  bankAccountNumber: 'Account number',
  nid: 'NID',
  employmentType: 'Employment type',
  status: 'Status',
  joiningDate: 'Joining date',
  probationEndDate: 'Probation end',
  confirmationDate: 'Confirmation date',
  workLocation: 'Work location',
  departmentId: 'Department',
  designationId: 'Designation',
  gradeId: 'Grade',
  managerId: 'Manager',
  photoUrl: 'Profile photo',
  emergencyContactName: 'Emergency contact',
  emergencyContactPhone: 'Emergency phone',
  emergencyContactRelation: 'Emergency relation',
};

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export const thisMonth = () => new Date().toISOString().slice(0, 7);
export const num = (v: number | string | null | undefined, unit?: string) => (v === null || v === undefined ? '—' : `${v}${unit === '%' ? '%' : ''}`);

/** Formats a numeric value in Bangladeshi Taka (৳). */
export const bdt = (v: number | string | null | undefined) => {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return '৳0.00';
  return `৳${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const W_ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const W_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below1000 = (n: number): string => {
  if (n === 0) return '';
  if (n < 20) return W_ONES[n];
  if (n < 100) return `${W_TENS[Math.floor(n / 10)]}${n % 10 ? `-${W_ONES[n % 10]}` : ''}`;
  return `${W_ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${below1000(n % 100)}` : ''}`;
};

/** Bangladeshi Lac/Crore/Thousand amount in words matching SPL Excel sheets. */
export function takaInWords(amount: number): string {
  const whole = Math.round(Math.abs(Number(amount) || 0));
  if (whole === 0) return 'Zero Taka Only.';
  const parts: string[] = [];
  const crore = Math.floor(whole / 10_000_000);
  const lac = Math.floor((whole % 10_000_000) / 100_000);
  const thousand = Math.floor((whole % 100_000) / 1000);
  const rest = whole % 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lac) parts.push(`${below1000(lac)} Lac`);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return `${amount < 0 ? 'Minus ' : ''}${parts.join(' ')} Taka Only.`;
}

/** Returns up to two uppercase initials for an employee avatar. */
export function initials(firstName: string, lastName?: string | null): string {
  const first = firstName.trim().charAt(0);
  const last = (lastName ?? '').trim().charAt(0);
  return `${first}${last}`.toUpperCase() || '?';
}

/** Human-readable tenure between a YYYY-MM-DD joining date and an optional end/reference date (defaults to today). */
export function tenureLabel(joiningDate: string | null | undefined, asOf?: string): string {
  if (!joiningDate || !/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) return '—';
  const endStr = asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : new Date().toISOString().slice(0, 10);
  if (endStr < joiningDate) return '0 Days';
  const [jy, jm, jd] = joiningDate.split('-').map(Number);
  const [ey, em] = endStr.split('-').map(Number);
  let months = (ey - jy) * 12 + (em - jm);
  const anchor = new Date(Date.UTC(jy, jm - 1 + months, Math.min(jd, new Date(Date.UTC(jy, jm + months, 0)).getUTCDate())));
  if (anchor.toISOString().slice(0, 10) > endStr) months--;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0 && rem === 0) {
    const days = Math.round((new Date(`${endStr}T00:00:00Z`).getTime() - new Date(`${joiningDate}T00:00:00Z`).getTime()) / 86_400_000);
    return `${days} ${days === 1 ? 'Day' : 'Days'}`;
  }
  return [
    years ? `${years} ${years === 1 ? 'Year' : 'Years'}` : '',
    rem ? `${rem} ${rem === 1 ? 'Month' : 'Months'}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Whole calendar days from today (or `fromDate`) until a YYYY-MM-DD target date. */
export function daysUntil(targetDate: string | null | undefined, fromDate?: string): number | null {
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return null;
  const base = fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate) ? fromDate : new Date().toISOString().slice(0, 10);
  return Math.round((new Date(`${targetDate}T00:00:00Z`).getTime() - new Date(`${base}T00:00:00Z`).getTime()) / 86_400_000);
}

/** Concise relative timestamp for notification feeds. */
export function timeAgo(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso);
}
