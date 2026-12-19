import { MigrationInterface, QueryRunner } from 'typeorm';

export class FulfillmentFoundation1797630000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE shop_projection (
      uuid uuid PRIMARY KEY,
      name text NOT NULL,
      source_version bigint NOT NULL CHECK(source_version > 0),
      synced_at timestamptz NOT NULL DEFAULT now()
    )`);

    await runner.query(`CREATE TABLE shop_address_projection (
      uuid uuid PRIMARY KEY,
      shop_uuid uuid NOT NULL REFERENCES shop_projection(uuid) ON DELETE RESTRICT,
      type text NOT NULL CHECK(type IN ('claims','returns','pickup')),
      address text NOT NULL,
      comment text,
      present boolean NOT NULL,
      source_version bigint NOT NULL CHECK(source_version > 0),
      CONSTRAINT shop_address_projection_uuid_shop_uq UNIQUE(uuid, shop_uuid)
    )`);

    await runner.query(`CREATE TABLE delivery_method (
      code text PRIMARY KEY CHECK(code IN ('pickup','shipping')),
      name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 256),
      enabled boolean NOT NULL DEFAULT true,
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);

    await runner.query(`INSERT INTO delivery_method(code, name) VALUES
      ('pickup', 'Самовывоз'), ('shipping', 'Отправка в ПВЗ')`);

    await runner.query(`CREATE TABLE carrier (
      uuid uuid PRIMARY KEY,
      code text NOT NULL UNIQUE CHECK(code ~ '^[a-z][a-z0-9_]{1,63}$'),
      name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 256),
      enabled boolean NOT NULL DEFAULT false,
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);

    await runner.query(`CREATE TABLE pickup_point (
      uuid uuid PRIMARY KEY,
      shop_uuid uuid NOT NULL REFERENCES shop_projection(uuid) ON DELETE RESTRICT,
      address_uuid uuid NOT NULL,
      name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 256),
      instructions text,
      enabled boolean NOT NULL DEFAULT false,
      version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(uuid, shop_uuid),
      FOREIGN KEY(address_uuid, shop_uuid)
        REFERENCES shop_address_projection(uuid, shop_uuid) ON DELETE RESTRICT
    )`);

    await runner.query('CREATE INDEX pickup_point_shop_idx ON pickup_point(shop_uuid, uuid)');

    await runner.query(`CREATE TABLE command_request (
      command_id uuid PRIMARY KEY,
      command_type text NOT NULL,
      request_hash text NOT NULL,
      result jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);

    await runner.query(`CREATE TABLE inbox_event (
      event_uuid uuid PRIMARY KEY,
      producer text NOT NULL,
      aggregate_type text NOT NULL,
      aggregate_uuid uuid NOT NULL,
      aggregate_version bigint NOT NULL CHECK(aggregate_version > 0),
      event_type text NOT NULL,
      schema_version integer NOT NULL CHECK(schema_version > 0),
      payload jsonb NOT NULL,
      status text NOT NULL CHECK(status IN ('processed','ignored','parked')),
      created_at timestamptz NOT NULL DEFAULT now(),
      processed_at timestamptz
    )`);

    await runner.query(`CREATE INDEX inbox_event_parked_idx
      ON inbox_event(producer, aggregate_type, aggregate_uuid, aggregate_version) WHERE status='parked'`);

    await runner.query(`CREATE TABLE sync_issue (
      event_uuid uuid PRIMARY KEY REFERENCES inbox_event(event_uuid),
      reason text NOT NULL,
      expected_version bigint NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    )`);

    await runner.query(`CREATE TABLE outbox_event (
      uuid uuid PRIMARY KEY,
      producer text NOT NULL,
      aggregate_type text NOT NULL,
      aggregate_id text NOT NULL,
      aggregate_version bigint NOT NULL CHECK(aggregate_version > 0),
      event_type text NOT NULL,
      schema_version integer NOT NULL DEFAULT 1,
      payload jsonb NOT NULL,
      occurred_at timestamptz NOT NULL DEFAULT now(),
      status text NOT NULL DEFAULT 'pending',
      attempts integer NOT NULL DEFAULT 0,
      next_attempt_at timestamptz DEFAULT now(),
      processing_started_at timestamptz,
      published_at timestamptz,
      last_error text,
      UNIQUE(producer, aggregate_type, aggregate_id, aggregate_version)
    )`);

    await runner.query('CREATE INDEX outbox_event_pending_idx ON outbox_event(status, next_attempt_at)');
  }

  async down(runner: QueryRunner): Promise<void> {
    const [row] = await runner.query(`SELECT EXISTS(SELECT 1 FROM carrier)
      OR EXISTS(SELECT 1 FROM pickup_point) OR EXISTS(SELECT 1 FROM command_request) AS present`);

    if (row.present) {
      throw new Error('Cannot remove existing fulfillment configuration');
    }

    await runner.query(`DROP TABLE outbox_event, sync_issue, inbox_event, command_request,
      pickup_point, carrier, delivery_method, shop_address_projection, shop_projection`);
  }
}
