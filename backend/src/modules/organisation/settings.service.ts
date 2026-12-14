import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { KpiSetting } from './organisation.entity';

/** Defaults come from the HR team's trackers. Everything is editable in the UI. */
export const KPI_DEFAULTS = {
  'recruitment.timeToFillDays': 30, // Avg time to fill < 30 days
  'recruitment.offerAcceptancePct': 80, // Offer acceptance > 80%
  'recruitment.criticalOpenTarget': 0,
  'recruitment.delayedDays': 30, // "Delayed positions (>30 days)"
  'probation.defaultMonths': 6,
  'probation.confirmationRatePct': 85, // Probation Confirmation Rate > 85%
  'probation.evaluationLeadDays': 15, // evaluation is "pending" this many days before probation ends
  'probation.extensionRiskPct': 20, // risk flags
  'probation.resignRiskPct': 10,
  'probation.terminationRiskPct': 10,
  'training.annualHoursTarget': 24, // > 24 hours per employee per year
  'training.mandatoryCompletionPct': 100,
  'training.coverageTargetPct': 100,
  'training.feedbackTargetPct': 80, // Training Feedback Score > 80%
  'training.coverageGoodPct': 90, // dept coverage: >= this is Good
  'training.coverageWarnPct': 60, // >= this is Need Improvement, below is Critical
  'training.gainGood': 15, // average post-pre score gain: >= Good
  'training.gainModerate': 5, // >= Moderate, below is Low
  'separation.noticeDays': 30,
} as const;
export type KpiKey = keyof typeof KPI_DEFAULTS;
export type KpiValues = Record<KpiKey, number>;

@Injectable()
export class SettingsService {
  constructor(@InjectRepository(KpiSetting) private readonly repo: Repository<KpiSetting>, private readonly audit: AuditService) {}

  async all(): Promise<KpiValues> {
    const rows = await this.repo.find();
    const out = { ...KPI_DEFAULTS } as KpiValues;
    for (const r of rows) if (r.key in KPI_DEFAULTS) out[r.key as KpiKey] = r.value;
    return out;
  }

  async update(patch: Record<string, number>, actor: AuthUser, meta: RequestMeta): Promise<KpiValues> {
    const unknown = Object.keys(patch).filter((k) => !(k in KPI_DEFAULTS));
    if (unknown.length) throw new BadRequestException(`Unknown settings: ${unknown.join(', ')}`);
    for (const [k, v] of Object.entries(patch)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10_000) throw new BadRequestException(`${k} must be a number between 0 and 10000`);
    }
    const before = await this.all();
    for (const [key, value] of Object.entries(patch)) await this.repo.save({ key, value });
    const after = await this.all();
    await this.audit.log({
      action: 'settings.update',
      actor,
      entity: 'kpi_settings',
      before: Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as KpiKey]])),
      after: Object.fromEntries(Object.keys(patch).map((k) => [k, after[k as KpiKey]])),
      meta,
    });
    return after;
  }
}
