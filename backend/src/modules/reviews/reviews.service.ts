import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { ReviewNote } from './review-note.entity';

export const REVIEW_MODULES = ['recruitment', 'probation', 'training', 'separation'] as const;
export type ReviewModule = (typeof REVIEW_MODULES)[number];
export interface ReviewBody {
  keyObservations?: string | null;
  challenges?: string | null;
  attentionAreas?: string | null;
  correctiveActions?: string | null;
}

@Injectable()
export class ReviewsService {
  constructor(@InjectRepository(ReviewNote) private readonly repo: Repository<ReviewNote>, private readonly audit: AuditService) {}

  private check(module: string, month: string): ReviewModule {
    if (!REVIEW_MODULES.includes(module as ReviewModule)) throw new BadRequestException('Unknown module');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('month must be YYYY-MM');
    return module as ReviewModule;
  }
  private need(user: AuthUser, module: ReviewModule, level: 'read' | 'write') {
    if (!user.permissions.includes(`${module}:${level}`)) throw new ForbiddenException({ message: 'You do not have permission to perform this action', code: 'FORBIDDEN' });
  }

  async get(module: string, month: string, user: AuthUser) {
    const m = this.check(module, month);
    this.need(user, m, 'read');
    const n = await this.repo.findOne({ where: { module: m, month } });
    return n ?? { module: m, month, keyObservations: null, challenges: null, attentionAreas: null, correctiveActions: null, updatedByEmail: null, updatedAt: null };
  }

  async save(module: string, month: string, body: ReviewBody, user: AuthUser, meta: RequestMeta) {
    const m = this.check(module, month);
    this.need(user, m, 'write');
    const cur = await this.repo.findOne({ where: { module: m, month } });
    const next = {
      module: m,
      month,
      keyObservations: body.keyObservations ?? null,
      challenges: body.challenges ?? null,
      attentionAreas: body.attentionAreas ?? null,
      correctiveActions: body.correctiveActions ?? null,
      updatedByEmail: user.email,
    };
    const saved = await this.repo.save({ ...(cur ?? {}), ...next } as ReviewNote);
    await this.audit.log({ action: 'review.save', actor: user, entity: `review:${m}`, entityId: month, before: cur ? { ...cur } : null, after: { ...next }, meta });
    return saved;
  }
}
