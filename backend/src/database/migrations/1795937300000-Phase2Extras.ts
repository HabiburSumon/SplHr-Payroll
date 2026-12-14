import { MigrationInterface, QueryRunner } from 'typeorm';

/** Sequences, CHECK constraints and a one-off backfill for the phase 2 tables. */
export class Phase2Extras1795937300000 implements MigrationInterface {
  name = 'Phase2Extras1795937300000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE SEQUENCE IF NOT EXISTS requisition_no_seq START 1`);
    await q.query(`CREATE SEQUENCE IF NOT EXISTS training_session_no_seq START 1`);

    const checks: [string, string, string][] = [
      ['requisitions', 'chk_req_status', `status IN ('open','pipeline','offer_sent','joined','closed','hold','cancelled')`],
      ['requisitions', 'chk_req_qty', `vacancy_qty >= 1 AND vacancy_qty <= 500`],
      ['requisitions', 'chk_req_offer', `offer_decision IS NULL OR offer_decision IN ('pending','accepted','rejected')`],
      ['requisitions', 'chk_req_source', `source IS NULL OR source IN ('bdjobs','linkedin','referral','internal_reference','agency','other')`],
      [
        'requisitions',
        'chk_req_delay',
        `delay_reason IS NULL OR delay_reason IN ('salary_mismatch','candidate_unavailable','slow_interview_panel','skill_shortage','budget_pending','delayed_approval','other')`,
      ],
      ['probation_records', 'chk_prob_status', `status IN ('under_probation','extended','confirmed','terminated','resigned')`],
      ['probation_records', 'chk_prob_decision', `final_decision IN ('pending','permanent','extended','terminated','resigned')`],
      ['probation_records', 'chk_prob_months', `probation_months BETWEEN 1 AND 24`],
      ['probation_records', 'chk_prob_dates', `end_date >= start_date`],
      ['probation_evaluations', 'chk_eval_reco', `recommendation IN ('confirm','extend','terminate')`],
      ['training_sessions', 'chk_ts_category', `category IN ('compliance','technical','leadership','soft_skills','safety','erp_hris','other')`],
      ['training_sessions', 'chk_ts_source', `source IN ('internal','external')`],
      ['training_sessions', 'chk_ts_nature', `nature IN ('mandatory','development')`],
      ['training_sessions', 'chk_ts_status', `status IN ('planned','completed','cancelled')`],
      ['training_sessions', 'chk_ts_hours', `duration_hours > 0 AND duration_hours <= 80`],
      ['training_participants', 'chk_tp_attendance', `attendance IN ('present','absent')`],
      ['training_participants', 'chk_tp_scores', `(pre_score IS NULL OR pre_score BETWEEN 0 AND 100) AND (post_score IS NULL OR post_score BETWEEN 0 AND 100) AND (feedback_score IS NULL OR feedback_score BETWEEN 0 AND 100)`],
      ['training_participants', 'chk_tp_eval', `evaluation IS NULL OR evaluation IN ('excellent','good','average','need_improvement')`],
      ['separation_records', 'chk_sep_status', `status IN ('submitted','accepted','completed','withdrawn','rejected')`],
      ['separation_records', 'chk_sep_category', `exit_category IN ('voluntary','involuntary')`],
      ['separation_records', 'chk_sep_dates', `last_working_date >= resignation_date`],
      ['review_notes', 'chk_notes_module', `module IN ('recruitment','probation','training','separation')`],
    ];
    for (const [table, name, expr] of checks) await q.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} CHECK (${expr})`);

    // An employee can have at most one open (submitted/accepted) separation at a time.
    await q.query(
      `CREATE UNIQUE INDEX uq_separation_open_per_employee ON separation_records (employee_id) WHERE status IN ('submitted','accepted')`,
    );

    // Employees already on probation before this release get a tracker row.
    await q.query(`
      INSERT INTO probation_records (employee_id, start_date, probation_months, original_end_date, end_date, status, final_decision)
      SELECT e.id, e.joining_date, 6,
             COALESCE(e.probation_end_date, (e.joining_date + INTERVAL '6 months' - INTERVAL '1 day')::date),
             COALESCE(e.probation_end_date, (e.joining_date + INTERVAL '6 months' - INTERVAL '1 day')::date),
             'under_probation', 'pending'
        FROM employees e
       WHERE e.employment_type = 'probation' AND e.deleted_at IS NULL
         AND COALESCE(e.probation_end_date, (e.joining_date + INTERVAL '6 months' - INTERVAL '1 day')::date) >= e.joining_date
         AND NOT EXISTS (SELECT 1 FROM probation_records p WHERE p.employee_id = e.id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS uq_separation_open_per_employee`);
    const drops: [string, string][] = [
      ['review_notes', 'chk_notes_module'], ['separation_records', 'chk_sep_dates'], ['separation_records', 'chk_sep_category'],
      ['separation_records', 'chk_sep_status'], ['training_participants', 'chk_tp_eval'], ['training_participants', 'chk_tp_scores'],
      ['training_participants', 'chk_tp_attendance'], ['training_sessions', 'chk_ts_hours'], ['training_sessions', 'chk_ts_status'],
      ['training_sessions', 'chk_ts_nature'], ['training_sessions', 'chk_ts_source'], ['training_sessions', 'chk_ts_category'],
      ['probation_evaluations', 'chk_eval_reco'], ['probation_records', 'chk_prob_dates'], ['probation_records', 'chk_prob_months'],
      ['probation_records', 'chk_prob_decision'], ['probation_records', 'chk_prob_status'], ['requisitions', 'chk_req_delay'],
      ['requisitions', 'chk_req_source'], ['requisitions', 'chk_req_offer'], ['requisitions', 'chk_req_qty'], ['requisitions', 'chk_req_status'],
    ];
    for (const [t, n] of drops) await q.query(`ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ${n}`);
    await q.query(`DROP SEQUENCE IF EXISTS training_session_no_seq`);
    await q.query(`DROP SEQUENCE IF EXISTS requisition_no_seq`);
  }
}
