import {
  calculateSplPayroll,
  calculateStructureBreakdown,
  canTransitionPayRun,
  computeMonthlyVariableLines,
  countWorkingDaysInMonth,
  recalcPayslipTotals,
  takaInWords,
} from './payroll.util';

describe('payroll.util', () => {
  test('calculates structure breakdown with % of gross, % of basic, and fixed deductions', () => {
    const res = calculateStructureBreakdown(60000, [
      { componentId: '1', code: 'BASIC', name: 'Basic Salary', category: 'earning', calcType: 'percentage', rateOrAmount: 50, percentBase: 'gross', isTaxable: true, sortOrder: 10 },
      { componentId: '2', code: 'HRA', name: 'House Rent', category: 'earning', calcType: 'percentage', rateOrAmount: 50, percentBase: 'basic', isTaxable: true, sortOrder: 20 },
      { componentId: '3', code: 'MED', name: 'Medical', category: 'earning', calcType: 'percentage', rateOrAmount: 10, percentBase: 'basic', isTaxable: false, sortOrder: 30 },
      { componentId: '4', code: 'CONV', name: 'Conveyance', category: 'earning', calcType: 'fixed', rateOrAmount: 3000, percentBase: null, isTaxable: false, sortOrder: 40 },
      { componentId: '5', code: 'PF', name: 'Provident Fund', category: 'deduction', calcType: 'percentage', rateOrAmount: 5, percentBase: 'basic', isTaxable: false, sortOrder: 120 },
      { componentId: '6', code: 'TAX', name: 'Tax / AIT', category: 'deduction', calcType: 'fixed', rateOrAmount: 1000, percentBase: null, isTaxable: false, sortOrder: 110 },
    ]);

    expect(res.basicSalary).toBe(30000);
    expect(res.grossSalary).toBe(51000); // 30000 + 15000 + 3000 + 3000
    expect(res.totalAllowances).toBe(21000);
    expect(res.totalDeductions).toBe(2500); // 1500 + 1000
    expect(res.netSalary).toBe(48500);
  });

  test('computes variable lines for overtime, conveyance, absent/unpaid leave, and late penalty', () => {
    const lines = computeMonthlyVariableLines({
      workingDays: 20,
      basicSalary: 32000,
      grossSalary: 40000,
      absentDays: 1,
      unpaidLeaveDays: 1,
      lateDays: 3,
      lateThresholdCount: 3,
      lateDeductionDays: 0.5,
      lateDeductionEnabled: true,
      overtimeHours: 4,
      overtimeRateMultiplier: 1.5,
      conveyanceAmount: 1850,
      includeConveyance: true,
      conveyanceTaxable: false,
    });

    const byCode = new Map(lines.map((l) => [l.code, l]));
    expect(byCode.get('OT')?.amount).toBe(1200); // hourly = 32000/(20*8) = 200; 4 * 200 * 1.5
    expect(byCode.get('CONV_REIMB')?.amount).toBe(1850);
    expect(byCode.get('CONV_REIMB')?.isTaxable).toBe(false);
    expect(byCode.get('ABSENT')?.amount).toBe(4000); // 2 * (40000/20)
    expect(byCode.get('LATE')?.amount).toBe(1000); // 0.5 * 2000

    const totals = recalcPayslipTotals(lines);
    expect(totals.grossEarnings).toBe(3050);
    expect(totals.totalDeductions).toBe(5000);
  });

  test('enforces valid pay run workflow transitions', () => {
    expect(canTransitionPayRun('draft', 'under_review')).toBe(true);
    expect(canTransitionPayRun('draft', 'paid')).toBe(false);
    expect(canTransitionPayRun('under_review', 'approved')).toBe(true);
    expect(canTransitionPayRun('under_review', 'draft')).toBe(true);
    expect(canTransitionPayRun('approved', 'paid')).toBe(true);
    expect(canTransitionPayRun('paid', 'locked')).toBe(true);
    expect(canTransitionPayRun('locked', 'draft')).toBe(false);
  });

  test('formats BDT amounts in Bangladeshi Lac/Thousand words', () => {
    expect(takaInWords(0)).toBe('Zero Taka Only.');
    expect(takaInWords(126550)).toBe('One Lac Twenty Six Thousand Five Hundred Fifty Taka Only.');
  });

  test('calculates real-world SPL auto-calc formula (60/30/10, 7% PF, cash/bank split)', () => {
    const res = calculateSplPayroll({
      salary: 60000,
      payableDays: 30,
      conveyance: 2000,
      arrear: 1000,
      others: 500,
      pfEnabled: true,
      loanAdvance: 1500,
      incomeTax: 950,
      administrative: 0,
      cashAmount: 10000,
    });
    expect(res.basic).toBe(36000);
    expect(res.houseRent).toBe(18000);
    expect(res.medical).toBe(6000);
    expect(res.grossSalary).toBe(63500);
    expect(res.pfEmployee).toBe(4200);
    expect(res.pfEmployerContribution).toBe(4200);
    expect(res.totalDeduction).toBe(6650);
    expect(res.salaryPayable).toBe(56850);
    expect(res.cashAmount).toBe(10000);
    expect(res.bankAmount).toBe(46850);
    expect(res.splitValid).toBe(true);

    // Prorated payable days (15 of 30) with PF disabled
    const half = calculateSplPayroll({ salary: 30000, payableDays: 15, pfEnabled: false });
    expect(half.basic).toBe(9000);
    expect(half.houseRent).toBe(4500);
    expect(half.medical).toBe(1500);
    expect(half.grossSalary).toBe(15000);
    expect(half.pfEmployee).toBe(0);
    expect(half.bankAmount).toBe(15000);
  });

  test('counts working days in a month excluding Fri & Sat weekends', () => {
    // December 2026 has 31 days; Fri/Sat are 4,5, 11,12, 18,19, 25,26 => 8 weekend days => 23 working days
    expect(countWorkingDaysInMonth('2026-12', [5, 6])).toBe(23);
  });
});
