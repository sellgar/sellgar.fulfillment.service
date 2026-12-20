import { MigrationInterface, QueryRunner } from 'typeorm';

export class SystemReceivingMethods1797780000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    // Preserve effective pickup settings; a globally disabled method must not become enabled.
    await runner.query(`UPDATE shop_delivery_option s SET enabled=false, version=s.version+1, updated_at=now()
      FROM delivery_method m WHERE s.method_code=m.code AND m.code='pickup' AND NOT m.enabled AND s.enabled`);
    await runner.query("DELETE FROM shop_delivery_option WHERE method_code <> 'pickup'");
    await runner.query("DELETE FROM delivery_method WHERE code <> 'pickup'");
    await runner.query(`INSERT INTO delivery_method(code,name) VALUES ('pickup','Самовывоз')
      ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name`);
    await runner.query("INSERT INTO delivery_method(code,name) VALUES ('courier','Курьерская доставка')");
    await runner.query(`ALTER TABLE delivery_method
      DROP COLUMN enabled, DROP COLUMN version, DROP COLUMN created_at, DROP COLUMN updated_at,
      ADD CONSTRAINT delivery_method_system_code CHECK(code IN ('pickup','courier'))`);
  }

  async down(): Promise<void> {
    throw new Error(
      'Removed free-form receiving methods and their shop settings cannot be restored automatically',
    );
  }
}
