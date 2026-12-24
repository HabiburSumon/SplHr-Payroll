import { MigrationInterface, QueryRunner } from 'typeorm';

export class RenameStblToSpl1796500000000 implements MigrationInterface {
  name = 'RenameStblToSpl1796500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      DO $$
      DECLARE
        stbl_id uuid;
        spl_id uuid;
        stbl_last_no int;
      BEGIN
        SELECT id INTO stbl_id FROM "business_concerns" WHERE UPPER("code") = 'STBL' LIMIT 1;
        SELECT id INTO spl_id FROM "business_concerns" WHERE UPPER("code") = 'SPL' LIMIT 1;

        IF stbl_id IS NOT NULL AND spl_id IS NULL THEN
          UPDATE "business_concerns"
             SET "code" = 'SPL',
                 "name" = 'Smart Properties Ltd.',
                 "updated_at" = now()
           WHERE "id" = stbl_id;
        ELSIF stbl_id IS NOT NULL AND spl_id IS NOT NULL THEN
          UPDATE "employees" SET "business_id" = spl_id WHERE "business_id" = stbl_id;
          UPDATE "training_sessions" SET "business_id" = spl_id WHERE "business_id" = stbl_id;
          UPDATE "requisitions" SET "business_id" = spl_id WHERE "business_id" = stbl_id;
          UPDATE "pay_runs" SET "business_id" = spl_id WHERE "business_id" = stbl_id;

          UPDATE "units" u
             SET "business_id" = spl_id
           WHERE u."business_id" = stbl_id
             AND NOT EXISTS (
               SELECT 1 FROM "units" existing
                WHERE existing."business_id" = spl_id
                  AND existing."name" = u."name"
             );

          SELECT "last_no" INTO stbl_last_no FROM "business_counters" WHERE "business_id" = stbl_id;
          IF stbl_last_no IS NOT NULL THEN
            INSERT INTO "business_counters" ("business_id", "last_no")
            VALUES (spl_id, stbl_last_no)
            ON CONFLICT ("business_id")
            DO UPDATE SET "last_no" = GREATEST("business_counters"."last_no", EXCLUDED."last_no");
          END IF;

          UPDATE "business_concerns"
             SET "name" = 'Smart Properties Ltd.',
                 "is_active" = true,
                 "updated_at" = now()
           WHERE "id" = spl_id;

          UPDATE "business_concerns"
             SET "is_active" = false,
                 "updated_at" = now()
           WHERE "id" = stbl_id;
        ELSIF spl_id IS NOT NULL THEN
          UPDATE "business_concerns"
             SET "name" = 'Smart Properties Ltd.',
                 "updated_at" = now()
           WHERE "id" = spl_id
             AND LOWER(TRIM("name")) IN ('smart properties ltd', 'smart properties ltd.');
        END IF;
      END $$;
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      UPDATE "business_concerns"
         SET "code" = 'STBL',
             "name" = 'Smart properties Ltd',
             "updated_at" = now()
       WHERE UPPER("code") = 'SPL'
         AND NOT EXISTS (SELECT 1 FROM "business_concerns" WHERE UPPER("code") = 'STBL')
    `);
  }
}
