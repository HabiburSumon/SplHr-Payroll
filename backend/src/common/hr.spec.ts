import { addMonths, avg, higherIsBetter, lengthOfService, lowerIsBetter, monthRange, pct, probationEnd, daysBetween } from './hr';

describe('date helpers', () => {
  it('matches the probation example from the HR tracker (10 Jan + 6 months = 9 Jul)', () => {
    expect(probationEnd('2026-01-10', 6)).toBe('2026-07-09');
    expect(probationEnd('2026-02-15', 6)).toBe('2026-08-14');
  });
  it('clamps month-end additions', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
  });
  it('counts days between dates', () => {
    expect(daysBetween('2026-05-05', '2026-05-25')).toBe(20); // sample row 1: 20 days to fill
    expect(daysBetween('2026-05-10', '2026-06-01')).toBe(22); // sample row 3: 22 days to fill
  });
  it('builds month ranges, including leap February', () => {
    expect(monthRange('2026-05')).toEqual({ month: '2026-05', from: '2026-05-01', to: '2026-05-31' });
    expect(monthRange('2024-02').to).toBe('2024-02-29');
    expect(monthRange('garbage').month).toMatch(/^\d{4}-\d{2}$/);
  });
  it('writes length of service the way HR does', () => {
    expect(lengthOfService('2024-01-10', '2026-06-04')).toBe('2 Years 4 Months');
    expect(lengthOfService('2025-08-15', '2026-06-17')).toBe('10 Months');
    expect(lengthOfService('2025-01-01', '2026-01-01')).toBe('1 Year');
    expect(lengthOfService('2026-06-01', '2026-06-12')).toBe('11 Days');
    expect(lengthOfService('2026-06-10', '2026-06-01')).toBe('0 Days');
  });
});

describe('math and traffic lights', () => {
  it('computes percentages and averages safely', () => {
    expect(pct(7, 9)).toBe(77.8);
    expect(pct(1, 0)).toBeNull();
    expect(avg([20, 22, 24])).toBe(22);
    expect(avg([])).toBeNull();
  });
  it('rates higher-is-better KPIs (confirmation rate target 85)', () => {
    expect(higherIsBetter(90, 85, 70)).toBe('green');
    expect(higherIsBetter(80, 85, 70)).toBe('yellow');
    expect(higherIsBetter(33.3, 85, 70)).toBe('red');
    expect(higherIsBetter(null, 85, 70)).toBeNull();
  });
  it('rates lower-is-better KPIs (time to fill target 30 days)', () => {
    expect(lowerIsBetter(24, 30, 45)).toBe('green');
    expect(lowerIsBetter(40, 30, 45)).toBe('yellow');
    expect(lowerIsBetter(60, 30, 45)).toBe('red');
  });
});
