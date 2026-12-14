import { redact } from './audit.service';

describe('audit redaction', () => {
  it('hides secrets, flattens dates, drops nested objects', () => {
    const out = redact({
      email: 'a@b.com',
      passwordHash: '$argon2id$...',
      nidEncrypted: 'v1:abc',
      nid: '1234567890',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      department: { id: 'x' },
      n: 3,
    });
    expect(out).toEqual({
      email: 'a@b.com',
      passwordHash: '[redacted]',
      nidEncrypted: '[redacted]',
      nid: '[redacted]',
      createdAt: '2026-01-01T00:00:00.000Z',
      n: 3,
    });
  });
  it('keeps null secrets as null and handles empty input', () => {
    expect(redact({ nid: null })).toEqual({ nid: null });
    expect(redact(null)).toBeNull();
  });
});
