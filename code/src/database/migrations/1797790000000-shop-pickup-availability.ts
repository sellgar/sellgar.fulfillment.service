import { MigrationInterface, QueryRunner } from 'typeorm';

export class ShopPickupAvailability1797790000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE pickup_point DROP COLUMN enabled');
  }

  async down(): Promise<void> {
    throw new Error('The removed global pickup-point availability cannot be restored automatically');
  }
}
