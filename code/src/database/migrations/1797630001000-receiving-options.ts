import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReceivingOptions1797630001000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE carrier_pickup_point (
      uuid uuid PRIMARY KEY,
      carrier_uuid uuid NOT NULL REFERENCES carrier(uuid) ON DELETE RESTRICT,
      code text NOT NULL CHECK(length(btrim(code)) BETWEEN 1 AND 128),
      name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 256),
      address text NOT NULL CHECK(length(btrim(address)) BETWEEN 1 AND 4096),
      instructions text,
      enabled boolean NOT NULL DEFAULT false,
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(carrier_uuid, code),
      UNIQUE(uuid, carrier_uuid)
    )`);

    await runner.query(
      'CREATE INDEX carrier_pickup_point_carrier_idx ON carrier_pickup_point(carrier_uuid, uuid)',
    );

    await runner.query(`CREATE TABLE shop_carrier (
      uuid uuid PRIMARY KEY,
      shop_uuid uuid NOT NULL REFERENCES shop_projection(uuid) ON DELETE RESTRICT,
      carrier_uuid uuid NOT NULL REFERENCES carrier(uuid) ON DELETE RESTRICT,
      enabled boolean NOT NULL DEFAULT false,
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(shop_uuid, carrier_uuid),
      UNIQUE(uuid, shop_uuid, carrier_uuid)
    )`);

    await runner.query(`CREATE TABLE shop_delivery_option (
      uuid uuid PRIMARY KEY,
      shop_uuid uuid NOT NULL REFERENCES shop_projection(uuid) ON DELETE RESTRICT,
      method_code text NOT NULL REFERENCES delivery_method(code) ON DELETE RESTRICT,
      name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 256),
      enabled boolean NOT NULL DEFAULT false,
      sort_order integer NOT NULL DEFAULT 0 CHECK(sort_order >= 0),
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(shop_uuid, method_code),
      UNIQUE(uuid, shop_uuid)
    )`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const [row] = await runner.query(`SELECT EXISTS(SELECT 1 FROM carrier_pickup_point)
      OR EXISTS(SELECT 1 FROM shop_carrier) OR EXISTS(SELECT 1 FROM shop_delivery_option) AS present`);

    if (row.present) {
      throw new Error('Cannot remove existing receiving options');
    }

    await runner.query('DROP TABLE shop_delivery_option, shop_carrier, carrier_pickup_point');
  }
}
