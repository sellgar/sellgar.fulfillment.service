import { MigrationInterface, QueryRunner } from 'typeorm';

export class IndependentReceivingCatalogs1797760000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE receiving_pickup_point (
      uuid uuid PRIMARY KEY,
      name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 256),
      address text NOT NULL CHECK(length(btrim(address)) BETWEEN 1 AND 4096),
      instructions text,
      enabled boolean NOT NULL DEFAULT false,
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await runner.query(`INSERT INTO receiving_pickup_point
      SELECT p.uuid, p.name, a.address, p.instructions, p.enabled AND a.present AND a.type='pickup',
        p.version, p.created_at, p.updated_at
      FROM pickup_point p JOIN shop_address_projection a ON a.uuid=p.address_uuid AND a.shop_uuid=p.shop_uuid`);
    await runner.query(`INSERT INTO receiving_pickup_point
      SELECT uuid, name, address, instructions, enabled, version, created_at, updated_at
      FROM carrier_pickup_point`);
    await runner.query(`CREATE TABLE shop_pickup_point (
      uuid uuid PRIMARY KEY,
      shop_uuid uuid NOT NULL REFERENCES shop_projection(uuid) ON DELETE RESTRICT,
      pickup_point_uuid uuid NOT NULL REFERENCES receiving_pickup_point(uuid) ON DELETE RESTRICT,
      enabled boolean NOT NULL DEFAULT false,
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT shop_pickup_point_shop_pickup_point_uq UNIQUE(shop_uuid, pickup_point_uuid)
    )`);
    await runner.query(`INSERT INTO shop_pickup_point
      SELECT gen_random_uuid(), shop_uuid, uuid, enabled, 1, created_at, updated_at FROM pickup_point`);
    await runner.query(
      `DROP TABLE pickup_point, shop_carrier, carrier_pickup_point, carrier, shop_address_projection`,
    );
    await runner.query('ALTER TABLE receiving_pickup_point RENAME TO pickup_point');
    await runner.query('ALTER TABLE delivery_method DROP CONSTRAINT delivery_method_code_check');
    await runner.query(
      'ALTER TABLE delivery_method ADD CONSTRAINT delivery_method_code_length CHECK(length(code) BETWEEN 1 AND 64)',
    );
    await runner.query('ALTER TABLE shop_delivery_option DROP COLUMN name, DROP COLUMN sort_order');
  }

  async down(): Promise<void> {
    throw new Error(
      'Independent shared pickup points cannot be converted back to shop/carrier-owned points without losing relationships',
    );
  }
}
