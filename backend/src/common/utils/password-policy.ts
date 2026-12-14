import { randomInt } from 'crypto';

export interface PasswordCheck {
  valid: boolean;
  problems: string[];
}

const COMMON = new Set(['password123', 'password@123', '1234567890', 'qwertyuiop', 'admin12345', 'welcome123']);

/** Password policy (SRS ADM-USR-02): length, mixed classes, no obvious or common values. */
export function checkPassword(password: string, context: { email?: string } = {}): PasswordCheck {
  const problems: string[] = [];
  if (password.length < 10) problems.push('must be at least 10 characters');
  if (password.length > 128) problems.push('must be at most 128 characters');
  if (!/[a-z]/.test(password)) problems.push('must include a lowercase letter');
  if (!/[A-Z]/.test(password)) problems.push('must include an uppercase letter');
  if (!/[0-9]/.test(password)) problems.push('must include a digit');
  if (!/[^A-Za-z0-9]/.test(password)) problems.push('must include a symbol');
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) problems.push('is too common');
  const local = context.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) problems.push('must not contain your email name');
  return { valid: problems.length === 0, problems };
}

export function generateTempPassword(): string {
  const pick = (chars: string) => chars[randomInt(chars.length)];
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%^&*?';
  const all = lower + upper + digits + symbols;
  const chars = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  while (chars.length < 16) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
