import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { SYSTEM_ACTOR, SeparationsService } from './separation.service';

const LOCK_KEY = 774_411;

/**
 * Every night, finish separations whose last working day has passed (HR-SEP-10: deactivate access).
 * A PostgreSQL advisory lock makes sure only one API replica runs the job.
 */
@Injectable()
export class SeparationScheduler {
  private readonly logger = new Logger(SeparationScheduler.name);
  constructor(private readonly svc: SeparationsService, private readonly ds: DataSource) {}

  @Cron('10 0 * * *', { timeZone: 'Asia/Dhaka' })
  async nightly() {
    if (process.env.NODE_ENV === 'test') return;
    const qr = this.ds.createQueryRunner();
    await qr.connect();
    try {
      const [{ locked }] = await qr.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_KEY]);
      if (!locked) return;
      try {
        const r = await this.svc.completeDue();
        this.logger.log(`Separation job: completed ${r.completed}, failed ${r.failed.length} (as ${SYSTEM_ACTOR.email})`);
      } finally {
        await qr.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
      }
    } catch (e) {
      this.logger.error(`Separation job failed: ${(e as Error).message}`);
    } finally {
      await qr.release();
    }
  }
}
