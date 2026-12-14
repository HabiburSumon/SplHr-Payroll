import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service';

const cfg = (over: Record<string, string> = {}) =>
  new ConfigService({
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    FIELD_HASH_KEY: Buffer.alloc(32, 2).toString('base64'),
    ...over,
  });

describe('CryptoService', () => {
  const svc = new CryptoService(cfg());

  it('round-trips a value and never stores plaintext', () => {
    const enc = svc.encrypt('1234567890')!;
    expect(enc.startsWith('v1:')).toBe(true);
    expect(enc).not.toContain('1234567890');
    expect(svc.decrypt(enc)).toBe('1234567890');
  });

  it('uses a fresh IV each time', () => {
    expect(svc.encrypt('same')).not.toBe(svc.encrypt('same'));
  });

  it('detects tampering (GCM auth tag)', () => {
    const [v, iv, tag, data] = svc.encrypt('secret')!.split(':');
    const flipped = Buffer.from(data, 'base64');
    flipped[0] ^= 0xff;
    expect(() => svc.decrypt([v, iv, tag, flipped.toString('base64')].join(':'))).toThrow();
  });

  it('cannot decrypt with another key', () => {
    const other = new CryptoService(cfg({ FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64') }));
    expect(() => other.decrypt(svc.encrypt('x'))).toThrow();
  });

  it('handles empty values', () => {
    expect(svc.encrypt('')).toBeNull();
    expect(svc.encrypt(null)).toBeNull();
    expect(svc.decrypt(null)).toBeNull();
  });

  it('hash is deterministic, case/space-insensitive, and not reversible plaintext', () => {
    expect(svc.hash(' ABC ')).toBe(svc.hash('abc'));
    expect(svc.hash('abc')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('masks all but the last four characters', () => {
    expect(svc.mask('1234567890')).toBe('******7890');
    expect(svc.mask('123')).toBe('****');
    expect(svc.mask(null)).toBeNull();
  });

  it('rejects keys of the wrong length', () => {
    expect(() => new CryptoService(cfg({ FIELD_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }))).toThrow();
  });
});
