import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { CursorPagination } from '@sellgar/pagination';
import { DataSource } from 'typeorm';

import { ReceivingOptionsQuery } from '../src/catalog/receiving-options.query';
import { FulfillmentDatabaseOptions } from '../src/database/fulfillment-database.options';
import { FulfillmentFoundation1797630000000 } from '../src/database/migrations/1797630000000-fulfillment-foundation';
import { ReceivingOptions1797630001000 } from '../src/database/migrations/1797630001000-receiving-options';
import { ProjectionRecoveryScheduling1797630002000 } from '../src/database/migrations/1797630002000-projection-recovery-scheduling';
import { IndependentReceivingCatalogs1797760000000 } from '../src/database/migrations/1797760000000-independent-receiving-catalogs';
import { SystemReceivingMethods1797780000000 } from '../src/database/migrations/1797780000000-system-receiving-methods';

describe('Shop-only pickup availability migration', () => {
  it('preserves points and shop connections; a previously globally disabled connected point becomes available', async () => {
    const schema = `shop_pickup_${randomUUID().replace(/-/g, '')}`;
    const file = process.env.FULFILLMENT_TEST_ENV_FILE;
    const env = { ...(file ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env };
    const options = FulfillmentDatabaseOptions.create({ ...env, FULFILLMENT_DATABASE_SCHEMA: schema });
    const admin = await new DataSource({ ...options, entities: [], migrations: [] }).initialize();
    let db: DataSource | undefined;
    const shopUuid = randomUUID(),
      pointUuid = randomUUID(),
      linkUuid = randomUUID();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      db = await new DataSource({
        ...options,
        migrations: [
          FulfillmentFoundation1797630000000,
          ReceivingOptions1797630001000,
          ProjectionRecoveryScheduling1797630002000,
          IndependentReceivingCatalogs1797760000000,
          SystemReceivingMethods1797780000000,
        ],
      }).initialize();
      await db.runMigrations();
      await db.query("INSERT INTO shop_projection(uuid,name,source_version) VALUES ($1,'Shop',1)", [
        shopUuid,
      ]);
      await db.query(
        "INSERT INTO pickup_point(uuid,name,address,instructions,enabled,version) VALUES ($1,'Point','Address','Instructions',false,9)",
        [pointUuid],
      );
      await db.query(
        "INSERT INTO shop_delivery_option(uuid,shop_uuid,method_code,enabled,version) VALUES ($1,$2,'pickup',true,2)",
        [randomUUID(), shopUuid],
      );
      await db.query(
        'INSERT INTO shop_pickup_point(uuid,shop_uuid,pickup_point_uuid,enabled,version) VALUES ($1,$2,$3,true,7)',
        [linkUuid, shopUuid, pointUuid],
      );
      await db.destroy();
      db = await new DataSource(options).initialize();
      expect(await db.runMigrations()).toHaveLength(1);
      expect(await db.query('SELECT uuid,name,address,instructions,version FROM pickup_point')).toEqual([
        { uuid: pointUuid, name: 'Point', address: 'Address', instructions: 'Instructions', version: '9' },
      ]);
      expect(await db.query('SELECT uuid,pickup_point_uuid,enabled,version FROM shop_pickup_point')).toEqual([
        { uuid: linkUuid, pickup_point_uuid: pointUuid, enabled: true, version: '7' },
      ]);
      expect(
        await db.query(
          "SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name='pickup_point' AND column_name='enabled'",
          [schema],
        ),
      ).toEqual([]);
      const receiving = new ReceivingOptionsQuery(
        db,
        new CursorPagination('shop-pickup-integration-secret-at-least-32'),
      );
      expect(
        (await receiving.pickupPoints({ shopUuid, limit: 50 })).items.map((point) => point.uuid),
      ).toEqual([pointUuid]);
      await db.query('UPDATE shop_pickup_point SET enabled=false WHERE uuid=$1', [linkUuid]);
      expect((await receiving.pickupPoints({ shopUuid, limit: 50 })).items).toEqual([]);
    } finally {
      if (db?.isInitialized) await db.destroy();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });
});
