/** Pure, unit-tested calculation and formatting helpers for the Payroll module. */

export type PayComponentCategory = 'earning' | 'deduction';
export type PayCalcType = 'fixed' | 'percentage';
export type PercentBase = 'basic' | 'gross';
export type PaymentMethod = 'bank_transfer' | 'cash' | 'cheque' | 'mobile_banking';
export type PayRunStatus = 'draft' | 'under_review' | 'approved' | 'paid' | 'locked';

export const PAY_RUN_TRANSITIONS: Record<PayRunStatus, PayRunStatus[]> = {
  draft: ['under_review'],
  under_review: ['draft', 'approved'],
  approved: ['under_review', 'paid'],
  paid: ['locked'],
  locked: [],
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank Transfer',
  cash: 'Cash',
  cheque: 'Cheque',
  mobile_banking: 'Mobile Banking',
};

export const PAY_STATUS_LABELS: Record<PayRunStatus, string> = {
  draft: 'Draft',
  under_review: 'Under Review',
  approved: 'Approved',
  paid: 'Paid',
  locked: 'Locked',
};

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export interface StructureLineInput {
  componentId: string;
  code: string;
  name: string;
  category: PayComponentCategory;
  calcType: PayCalcType;
  rateOrAmount: number;
  percentBase?: PercentBase | null;
  isTaxable: boolean;
  sortOrder: number;
}

export interface ComputedStructureLine extends StructureLineInput {
  computedAmount: number;
}

/**
 * Resolves a salary structure breakdown from a target gross salary (used when
 * components are `% of gross` or `% of basic`) plus fixed overrides.
 *
 * Order:
 * 1) `BASIC` is resolved first (percentage of gross or fixed).
 * 2) Remaining earnings are resolved (% of basic, % of gross, or fixed).
 * 3) Deductions are resolved (% of basic, % of gross, or fixed).
 */
export function calculateStructureBreakdown(
  targetGross: number,
  lines: StructureLineInput[],
): {
  items: ComputedStructureLine[];
  basicSalary: number;
  grossSalary: number;
  totalAllowances: number;
  totalDeductions: number;
  netSalary: number;
} {
  const safeGross = Math.max(0, round2(targetGross));
  const sorted = [...lines].sort((a, b) => a.sortOrder - b.sortOrder);

  // Pass 1: find Basic Salary first so `% of basic` components can reference it.
  let basicSalary = 0;
  const basicLine = sorted.find((l) => l.code === 'BASIC');
  if (basicLine) {
    if (basicLine.calcType === 'percentage') {
      basicSalary = round2((safeGross * Math.max(0, basicLine.rateOrAmount)) / 100);
    } else {
      basicSalary = Math.max(0, round2(basicLine.rateOrAmount));
    }
  } else {
    basicSalary = round2(safeGross * 0.5);
  }

  // Pass 2: compute every line item.
  const items: ComputedStructureLine[] = sorted.map((l) => {
    let computedAmount = 0;
    if (l.code === 'BASIC') {
      computedAmount = basicSalary;
    } else if (l.calcType === 'percentage') {
      const base = l.percentBase === 'gross' ? safeGross : basicSalary;
      computedAmount = round2((base * Math.max(0, l.rateOrAmount)) / 100);
    } else {
      computedAmount = Math.max(0, round2(l.rateOrAmount));
    }
    return { ...l, computedAmount };
  });

  const earningsTotal = round2(items.filter((i) => i.category === 'earning').reduce((s, i) => s + i.computedAmount, 0));
  const totalDeductions = round2(items.filter((i) => i.category === 'deduction').reduce((s, i) => s + i.computedAmount, 0));
  const grossSalary = earningsTotal > 0 ? earningsTotal : safeGross;
  const totalAllowances = round2(Math.max(0, grossSalary - basicSalary));
  const netSalary = round2(Math.max(0, grossSalary - totalDeductions));

  return { items, basicSalary, grossSalary, totalAllowances, totalDeductions, netSalary };
}

export interface DefaultScaleInput {
  defaultGross: number;
  basicPercent: number;
  houseRentPercent: number;
  medicalPercent: number;
  conveyanceFixed: number;
  pfPercent: number;
  taxPercent: number;
}

export interface ComponentRef {
  id: string;
  code: string;
  name: string;
  category: PayComponentCategory;
  calcType: PayCalcType;
  isTaxable: boolean;
  sortOrder: number;
}

/** Builds a standard salary breakdown from a grade scale (or default percentages). */
export function buildLinesFromScale(scale: DefaultScaleInput, componentsByCode: Map<string, ComponentRef>): StructureLineInput[] {
  const specs: { code: string; calcType: PayCalcType; value: number; base?: PercentBase | null }[] = [
    { code: 'BASIC', calcType: 'percentage', value: scale.basicPercent, base: 'gross' },
    { code: 'HRA', calcType: 'percentage', value: scale.houseRentPercent, base: 'basic' },
    { code: 'MED', calcType: 'percentage', value: scale.medicalPercent, base: 'basic' },
    { code: 'CONV', calcType: 'fixed', value: scale.conveyanceFixed, base: null },
  ];
  if (scale.pfPercent > 0) specs.push({ code: 'PF', calcType: 'percentage', value: scale.pfPercent, base: 'basic' });
  if (scale.taxPercent > 0) specs.push({ code: 'TAX', calcType: 'percentage', value: scale.taxPercent, base: 'gross' });

  const out: StructureLineInput[] = [];
  for (const s of specs) {
    const c = componentsByCode.get(s.code);
    if (!c) continue;
    out.push({
      componentId: c.id,
      code: c.code,
      name: c.name,
      category: c.category,
      calcType: s.calcType,
      rateOrAmount: s.value,
      percentBase: s.base ?? null,
      isTaxable: c.isTaxable,
      sortOrder: c.sortOrder,
    });
  }
  return out;
}

export interface MonthlyAdjustmentInputs {
  workingDays: number;
  basicSalary: number;
  grossSalary: number;
  absentDays: number;
  unpaidLeaveDays: number;
  lateDays: number;
  lateThresholdCount: number;
  lateDeductionDays: number;
  lateDeductionEnabled: boolean;
  overtimeHours: number;
  overtimeRateMultiplier: number;
  conveyanceAmount: number;
  includeConveyance: boolean;
  conveyanceTaxable: boolean;
}

export interface ComputedAdjustmentLine {
  code: string;
  name: string;
  category: PayComponentCategory;
  amount: number;
  isTaxable: boolean;
  source: 'overtime' | 'conveyance' | 'leave' | 'attendance';
  note: string;
  sortOrder: number;
}

/** Computes variable monthly payroll lines from Leave & Attendance and Movement & Conveyance. */
export function computeMonthlyVariableLines(input: MonthlyAdjustmentInputs): ComputedAdjustmentLine[] {
  const out: ComputedAdjustmentLine[] = [];
  const workDays = Math.max(1, input.workingDays || 22);
  const perDayGross = input.grossSalary / workDays;
  const hourlyBasic = input.basicSalary / (workDays * 8);

  if (input.overtimeHours > 0) {
    const otAmount = round2(input.overtimeHours * hourlyBasic * (input.overtimeRateMultiplier || 1.5));
    if (otAmount > 0) {
      out.push({
        code: 'OT',
        name: 'Overtime',
        category: 'earning',
        amount: otAmount,
        isTaxable: true,
        source: 'overtime',
        note: `${input.overtimeHours} hrs @ ${input.overtimeRateMultiplier || 1.5}x basic hourly rate`,
        sortOrder: 50,
      });
    }
  }

  if (input.includeConveyance && input.conveyanceAmount > 0) {
    out.push({
      code: 'CONV_REIMB',
      name: 'Movement & Conveyance Reimbursement',
      category: 'earning',
      amount: round2(input.conveyanceAmount),
      isTaxable: input.conveyanceTaxable,
      source: 'conveyance',
      note: input.conveyanceTaxable ? 'Taxable movement reimbursement' : 'Non-taxable movement reimbursement',
      sortOrder: 55,
    });
  }

  const totalAbsentOrUnpaid = round2((input.absentDays || 0) + (input.unpaidLeaveDays || 0));
  if (totalAbsentOrUnpaid > 0) {
    const ded = round2(totalAbsentOrUnpaid * perDayGross);
    if (ded > 0) {
      out.push({
        code: 'ABSENT',
        name: 'Absent / Unpaid Leave Deduction',
        category: 'deduction',
        amount: ded,
        isTaxable: false,
        source: input.unpaidLeaveDays > 0 && input.absentDays === 0 ? 'leave' : 'attendance',
        note: `${input.absentDays} absent + ${input.unpaidLeaveDays} unpaid leave day(s)`,
        sortOrder: 140,
      });
    }
  }

  if (input.lateDeductionEnabled && input.lateThresholdCount > 0 && input.lateDays >= input.lateThresholdCount) {
    const penaltyBlocks = Math.floor(input.lateDays / input.lateThresholdCount);
    const penaltyDays = round2(penaltyBlocks * Math.max(0, input.lateDeductionDays || 1));
    const lateDed = round2(penaltyDays * perDayGross);
    if (lateDed > 0) {
      out.push({
        code: 'LATE',
        name: 'Late Penalty',
        category: 'deduction',
        amount: lateDed,
        isTaxable: false,
        source: 'attendance',
        note: `${input.lateDays} late days (${penaltyDays} day penalty)`,
        sortOrder: 150,
      });
    }
  }

  return out;
}

export function recalcPayslipTotals(items: { category: PayComponentCategory; amount: number }[]): {
  grossEarnings: number;
  totalDeductions: number;
  netPay: number;
} {
  const grossEarnings = round2(items.filter((i) => i.category === 'earning').reduce((s, i) => s + Number(i.amount || 0), 0));
  const totalDeductions = round2(items.filter((i) => i.category === 'deduction').reduce((s, i) => s + Number(i.amount || 0), 0));
  return { grossEarnings, totalDeductions, netPay: round2(grossEarnings - totalDeductions) };
}

export function countWorkingDaysInMonth(month: string, weeklyOffDays: number[] = [5, 6]): number {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return 22;
  const offSet = new Set(weeklyOffDays);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let count = 0;
  for (let d = 1; d <= days; d++) {
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (!offSet.has(dow)) count++;
  }
  return count || 22;
}

export function canTransitionPayRun(from: PayRunStatus, to: PayRunStatus): boolean {
  return PAY_RUN_TRANSITIONS[from]?.includes(to) ?? false;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowThousand(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${belowThousand(n % 100)}` : ''}`;
}

/** Converts a BDT amount to Bangladeshi Lac / Crore / Thousand words (matching HR Excel sheets). */
export function takaInWords(amount: number): string {
  const abs = Math.abs(round2(amount));
  const whole = Math.round(abs);
  if (whole === 0) return 'Zero Taka Only.';

  const parts: string[] = [];
  const crore = Math.floor(whole / 10_000_000);
  const lac = Math.floor((whole % 10_000_000) / 100_000);
  const thousand = Math.floor((whole % 100_000) / 1000);
  const rest = whole % 1000;
  if (crore) parts.push(`${belowThousand(crore)} Crore`);
  if (lac) parts.push(`${belowThousand(lac)} Lac`);
  if (thousand) parts.push(`${belowThousand(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));

  return `${amount < 0 ? 'Minus ' : ''}${parts.join(' ')} Taka Only.`;
}

export function formatMonthTitle(month: string): string {
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const [y, m] = month.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return month;
  return `${names[m - 1]} ${y}`;
}

// ------------------------------------------------------------------ SPL Real-World Auto-Calculation Formula Engine

export interface PayrollFormulaSettings {
  monthDivisor: number;
  basicPercent: number;
  houseRentPercent: number;
  medicalPercent: number;
  pfPercent: number;
  beftnTxCode: string;
}

export const DEFAULT_PAYROLL_SETTINGS: PayrollFormulaSettings = {
  monthDivisor: 30,
  basicPercent: 60,
  houseRentPercent: 30,
  medicalPercent: 10,
  pfPercent: 7,
  beftnTxCode: '22',
};

export interface SplFormulaInput {
  salary: number;
  payableDays?: number;
  splAllowance?: number;
  conveyance?: number;
  arrear?: number;
  others?: number;
  pfEnabled?: boolean;
  loanAdvance?: number;
  incomeTax?: number;
  administrative?: number;
  cashAmount?: number;
  mobileBill?: number;
}

export interface SplFormulaResult {
  salary: number;
  payableDays: number;
  monthDivisor: number;
  splAllowance: number;
  basic: number;
  houseRent: number;
  medical: number;
  conveyance: number;
  arrear: number;
  others: number;
  grossSalary: number;
  pfEnabled: boolean;
  pfEmployee: number;
  pfEmployerContribution: number;
  loanAdvance: number;
  incomeTax: number;
  administrative: number;
  totalDeduction: number;
  salaryPayable: number;
  cashAmount: number;
  bankAmount: number;
  mobileBill: number;
  splitValid: boolean;
  amountInWords: string;
}

/**
 * Exact real-world Smart Properties Limited payroll calculation matching
 * `Project Wise Salary.xlsx`, `BEFTN Salary.xlsx`, and `Cash Salary.xlsx`.
 */
export function calculateSplPayroll(
  input: SplFormulaInput,
  settings: Partial<PayrollFormulaSettings> = {},
): SplFormulaResult {
  const s = { ...DEFAULT_PAYROLL_SETTINGS, ...settings };
  const divisor = Math.max(1, Number(s.monthDivisor || 30));
  const salary = Math.max(0, round2(input.salary));
  const payableDays = Math.max(0, Math.min(31, Number(input.payableDays ?? divisor)));
  const splAllowance = Math.max(0, round2(input.splAllowance ?? 0));
  const conveyance = Math.max(0, round2(input.conveyance ?? 0));
  const arrear = Math.max(0, round2(input.arrear ?? 0));
  const others = Math.max(0, round2(input.others ?? 0));
  const loanAdvance = Math.max(0, round2(input.loanAdvance ?? 0));
  const incomeTax = Math.max(0, round2(input.incomeTax ?? 0));
  const administrative = Math.max(0, round2(input.administrative ?? 0));
  const mobileBill = Math.max(0, round2(input.mobileBill ?? 0));
  const pfEnabled = !!input.pfEnabled;

  // Earnings
  const daySalary = (salary / divisor) * payableDays;
  const basic = round2(daySalary * (s.basicPercent / 100));
  const houseRent = round2(daySalary * (s.houseRentPercent / 100));
  const medical = round2(daySalary * (s.medicalPercent / 100));
  const grossSalary = round2(basic + houseRent + medical + conveyance + arrear + others);

  // Deductions
  const pfEmployee = pfEnabled ? round2(salary * (s.pfPercent / 100)) : 0;
  const pfEmployerContribution = pfEmployee;
  const totalDeduction = round2(pfEmployee + loanAdvance + incomeTax + administrative);

  // Net & Payment Split
  const salaryPayable = round2(grossSalary - totalDeduction);
  const cashAmount = Math.max(0, round2(input.cashAmount ?? 0));
  const bankAmount = round2(salaryPayable - cashAmount);
  const splitValid = Math.abs(round2(cashAmount + bankAmount) - salaryPayable) < 0.01;

  return {
    salary,
    payableDays,
    monthDivisor: divisor,
    splAllowance,
    basic,
    houseRent,
    medical,
    conveyance,
    arrear,
    others,
    grossSalary,
    pfEnabled,
    pfEmployee,
    pfEmployerContribution,
    loanAdvance,
    incomeTax,
    administrative,
    totalDeduction,
    salaryPayable,
    cashAmount,
    bankAmount,
    mobileBill,
    splitValid,
    amountInWords: takaInWords(salaryPayable),
  };
}
