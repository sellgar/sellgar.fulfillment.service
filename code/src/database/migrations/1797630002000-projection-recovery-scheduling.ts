import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProjectionRecoveryScheduling1797630002000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE sync_issue ADD COLUMN last_attempt_at timestamptz');
    await runner.query(`CREATE INDEX sync_issue_recovery_idx
      ON sync_issue(last_attempt_at NULLS FIRST, created_at) WHERE resolved_at IS NULL`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP INDEX sync_issue_recovery_idx');
    await runner.query('ALTER TABLE sync_issue DROP COLUMN last_attempt_at');
  }
}
