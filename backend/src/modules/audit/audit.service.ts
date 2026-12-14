import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Page, PaginationDto, toPage } from '../../common/dto/pagination.dto';
import { RequestMeta } from '../../common/types';
import { AuditLog } from './audit-log.entity';

export interface AuditEntry {
  action: string;
  actor?: { id: string; email: string } | null;
  entity?: string;
  entityId?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  meta?: RequestMeta;
}

const REDACT = new Set([
  'passwordHash',
  'password',
  'nidEncrypted',
  'nidHash',
  'nid',
  'bankAccountNumberEncrypted',
  'bankAccountNumber',
  'tokenHash',
]);

/** Remove secrets and sensitive values before they reach the audit log. */
export function redact<T extends Record<string, unknown> | null | undefined>(obj: T): Record<string, unknown> | null {
  if (!obj) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (REDACT.has(k)) out[k] = v === null || v === undefined ? v : '[redacted]';
    else if (v instanceof Date) out[k] = v.toISOString();
    else if (v && typeof v === 'object') continue; // skip relations / nested objects
    else out[k] = v;
  }
  return out;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  /** Never throws into the business flow: an audit failure is logged loudly instead. */
  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.repo.insert({
        actorUserId: entry.actor?.id ?? null,
        actorEmail: entry.actor?.email ?? null,
        action: entry.action,
        entity: entry.entity ?? null,
        entityId: entry.entityId ?? null,
        before: redact(entry.before ?? null) as never,
        after: redact(entry.after ?? null) as never,
        ip: entry.meta?.ip ?? null,
        userAgent: entry.meta?.userAgent?.slice(0, 255) ?? null,
      });
    } catch (err) {
      this.logger.error(`AUDIT WRITE FAILED for ${entry.action}: ${(err as Error).message}`);
    }
  }

  async search(
    q: PaginationDto & { action?: string; entity?: string; entityId?: string; actorUserId?: string; from?: string; to?: string },
  ): Promise<Page<AuditLog>> {
    const qb = this.repo.createQueryBuilder('a').orderBy('a.createdAt', 'DESC').addOrderBy('a.id', 'DESC');
    if (q.action) qb.andWhere('a.action ILIKE :action', { action: `${q.action}%` });
    if (q.entity) qb.andWhere('a.entity = :entity', { entity: q.entity });
    if (q.entityId) qb.andWhere('a.entityId = :entityId', { entityId: q.entityId });
    if (q.actorUserId) qb.andWhere('a.actorUserId = :actorUserId', { actorUserId: q.actorUserId });
    if (q.from) qb.andWhere('a.createdAt >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.createdAt <= :to', { to: q.to });
    const [rows, total] = await qb
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();
    return toPage(rows, total, q.page, q.limit);
  }
}
