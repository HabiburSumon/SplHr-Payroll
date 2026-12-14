import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Things the ORM cannot express:
 *  - employee number sequence
 *  - append-only audit log (UPDATE/DELETE blocked by trigger)
 *  - CHECK constraints so bad enum values cannot enter via SQL either
 */
export class SequencesTriggersChecks1795667300000 implements MigrationInterface {
  name = 'SequencesTriggersChecks1795667300000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE SEQUENCE IF NOT EXISTS employee_no_seq START 1 INCREMENT 1`);

    await q.query(`
      CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs is append-only';
      END;
      $$ LANGUAGE plpgsql`);
    await q.query(`
      CREATE TRIGGER audit_logs_no_update_delete
      BEFORE UPDATE OR DELETE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable()`);
    await q.query(`
      CREATE TRIGGER audit_logs_no_truncate
      BEFORE TRUNCATE ON audit_logs
      FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_immutable()`);

    await q.query(`ALTER TABLE users ADD CONSTRAINT chk_users_status CHECK (status IN ('active','inactive'))`);
    await q.query(`ALTER TABLE users ADD CONSTRAINT chk_users_email_lower CHECK (email = lower(email))`);
    await q.query(`ALTER TABLE roles ADD CONSTRAINT chk_roles_scope CHECK (data_scope IN ('own','team','department','all'))`);
    await q.query(`ALTER TABLE employees ADD CONSTRAINT chk_employees_status CHECK (status IN ('active','on_notice','separated','inactive'))`);
    await q.query(
      `ALTER TABLE employees ADD CONSTRAINT chk_employees_type CHECK (employment_type IN ('permanent','probation','contractual','part_time','intern'))`,
    );
    await q.query(`ALTER TABLE employees ADD CONSTRAINT chk_employees_gender CHECK (gender IS NULL OR gender IN ('male','female','other'))`);
    await q.query(`ALTER TABLE employees ADD CONSTRAINT chk_employees_not_own_manager CHECK (manager_id IS NULL OR manager_id <> id)`);
    await q.query(`ALTER TABLE departments ADD CONSTRAINT chk_departments_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE departments DROP CONSTRAINT chk_departments_not_own_parent`);
    await q.query(`ALTER TABLE employees DROP CONSTRAINT chk_employees_not_own_manager`);
    await q.query(`ALTER TABLE employees DROP CONSTRAINT chk_employees_gender`);
    await q.query(`ALTER TABLE employees DROP CONSTRAINT chk_employees_type`);
    await q.query(`ALTER TABLE employees DROP CONSTRAINT chk_employees_status`);
    await q.query(`ALTER TABLE roles DROP CONSTRAINT chk_roles_scope`);
    await q.query(`ALTER TABLE users DROP CONSTRAINT chk_users_email_lower`);
    await q.query(`ALTER TABLE users DROP CONSTRAINT chk_users_status`);
    await q.query(`DROP TRIGGER IF EXISTS audit_logs_no_truncate ON audit_logs`);
    await q.query(`DROP TRIGGER IF EXISTS audit_logs_no_update_delete ON audit_logs`);
    await q.query(`DROP FUNCTION IF EXISTS audit_logs_immutable()`);
    await q.query(`DROP SEQUENCE IF EXISTS employee_no_seq`);
  }
}
