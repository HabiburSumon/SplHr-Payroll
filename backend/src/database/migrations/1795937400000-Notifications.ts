import { MigrationInterface, QueryRunner } from 'typeorm';

export class Notifications1795937400000 implements MigrationInterface {
  name = 'Notifications1795937400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "category" character varying(30) NOT NULL,
        "action" character varying(80) NOT NULL,
        "title" character varying(160) NOT NULL,
        "message" text NOT NULL,
        "link" character varying(255),
        "actor_user_id" uuid,
        "actor_email" character varying(255),
        "entity" character varying(60),
        "entity_id" character varying(64),
        "is_read" boolean NOT NULL DEFAULT false,
        "read_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notifications_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_notifications_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_notifications_user_id" ON "notifications" ("user_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_notifications_user_read_created" ON "notifications" ("user_id", "is_read", "created_at")`);
    await queryRunner.query(`CREATE INDEX "IDX_notifications_user_created" ON "notifications" ("user_id", "created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_notifications_user_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_notifications_user_read_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_notifications_user_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "notifications"`);
  }
}
