import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'crypto';

const VERSION = 'v1';

/**
 * Field-level encryption for sensitive personal data (NID, bank account numbers).
 * AES-256-GCM with a random 96-bit IV per value. Format: v1:<iv>:<tag>:<ciphertext> (base64).
 * `hash()` gives a deterministic HMAC-SHA256 so uniqueness and lookups work
 * without storing the plaintext.
 */
@Injectable()
export class CryptoService {
  private readonly key: Buffer;
  private readonly hashKey: Buffer;

  constructor(config: ConfigService) {
    this.key = Buffer.from(config.getOrThrow<string>('FIELD_ENCRYPTION_KEY'), 'base64');
    this.hashKey = Buffer.from(config.getOrThrow<string>('FIELD_HASH_KEY'), 'base64');
    if (this.key.length !== 32 || this.hashKey.length !== 32) {
      throw new Error('FIELD_ENCRYPTION_KEY and FIELD_HASH_KEY must each be 32 bytes (base64)');
    }
  }

  encrypt(plain: string | null | undefined): string | null {
    if (plain === null || plain === undefined || plain === '') return null;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join(':');
  }

  decrypt(payload: string | null | undefined): string | null {
    if (!payload) return null;
    const [version, iv, tag, data] = payload.split(':');
    if (version !== VERSION || !iv || !tag || !data) {
      throw new Error('Unsupported encrypted payload format');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  }

  hash(plain: string | null | undefined): string | null {
    if (!plain) return null;
    return createHmac('sha256', this.hashKey).update(plain.trim().toLowerCase()).digest('hex');
  }

  /** Mask all but the last 4 characters, e.g. 1234567890 -> ******7890 */
  mask(plain: string | null | undefined): string | null {
    if (!plain) return null;
    return plain.length <= 4 ? '****' : '*'.repeat(plain.length - 4) + plain.slice(-4);
  }
}
