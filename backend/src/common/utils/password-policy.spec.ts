import { checkPassword, generateTempPassword } from './password-policy';

describe('password policy', () => {
  it('accepts a strong password', () => {
    expect(checkPassword('Tr1cky!Passw0rd').valid).toBe(true);
  });

  it.each([
    ['short1!A', 'at least 10'],
    ['alllowercase1!', 'uppercase'],
    ['ALLUPPERCASE1!', 'lowercase'],
    ['NoDigitsHere!!', 'digit'],
    ['NoSymbolsHere12', 'symbol'],
  ])('rejects %s', (pw, fragment) => {
    const r = checkPassword(pw);
    expect(r.valid).toBe(false);
    expect(r.problems.join(' ')).toContain(fragment);
  });

  it('rejects passwords containing the email name', () => {
    expect(checkPassword('Tr1cky!Passw0rd', { email: 'rahim.uddin@example.com' }).valid).toBe(true);
    expect(checkPassword('Xrahim.Uddin#2026', { email: 'rahim.uddin@example.com' }).valid).toBe(false);
  });

  it('generated temporary passwords always satisfy the policy', () => {
    for (let i = 0; i < 200; i++) expect(checkPassword(generateTempPassword()).valid).toBe(true);
  });
});
