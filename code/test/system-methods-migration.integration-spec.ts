import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { DataSource } from 'typeorm';

import { FulfillmentDatabaseOptions } from '../src/database/fulfillment-database.options';
import { FulfillmentFoundation1797630000000 } from '../src/database/migrations/1797630000000-fulfillment-foundation';
import { ReceivingOptions1797630001000 } from '../src/database/migrations/1797630001000-receiving-options';
import { ProjectionRecoveryScheduling1797630002000 } from '../src/database/migrations/1797630002000-projection-recovery-scheduling';
import { IndependentReceivingCatalogs1797760000000 } from '../src/database/migrations/1797760000000-independent-receiving-catalogs';

describe('System receiving methods migration', () => {
  it('preserves pickup and point identities, retires arbitrary methods and never enables courier implicitly', async () => {
    const schema = `system_methods_${randomUUID().replace(/-/g, '')}`;
    const file = process.env.FULFILLMENT_TEST_ENV_FILE;
    const env = { ...(file ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env };
    const options = FulfillmentDatabaseOptions.create({ ...env, FULFILLMENT_DATABASE_SCHEMA: schema });
    const admin = await new DataSource({ ...options, entities: [], migrations: [] }).initialize();
    let db: DataSource | undefined;
    const shop = randomUUID(),
      point = randomUUID(),
      pickupLink = randomUUID(),
      pointLink = randomUUID(),
      custom = randomUUID();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      db = await new DataSource({
        ...options,
        migrations: [
          FulfillmentFoundation1797630000000,
          ReceivingOptions1797630001000,
          ProjectionRecoveryScheduling1797630002000,
          IndependentReceivingCatalogs1797760000000,
        ],
      }).initialize();
      await db.runMigrations();
      await db.query("INSERT INTO shop_projection(uuid,name,source_version) VALUES ($1,'Shop',1)", [shop]);
      await db.query(
        "INSERT INTO pickup_point(uuid,name,address,enabled,version) VALUES ($1,'Point','Address',true,9)",
        [point],
      );
      await db.query(
        'INSERT INTO shop_pickup_point(uuid,shop_uuid,pickup_point_uuid,enabled,version) VALUES ($1,$2,$3,true,7)',
        [pointLink, shop, point],
      );
      await db.query("INSERT INTO delivery_method(code,name) VALUES ($1,'Any custom label')", [custom]);
      for (const [code, uuid] of [
        ['pickup', pickupLink],
        ['shipping', randomUUID()],
        [custom, randomUUID()],
      ])
        await db.query(
          'INSERT INTO shop_delivery_option(uuid,shop_uuid,method_code,enabled,version) VALUES ($1,$2,$3,true,4)',
          [uuid, shop, code],
        );
      await db.destroy();
      db = await new DataSource(options).initialize();
      expect(await db.runMigrations()).toHaveLength(2);
      expect(await db.query('SELECT code,name FROM delivery_method ORDER BY code')).toEqual([
        { code: 'courier', name: 'Курьерская доставка' },
        { code: 'pickup', name: 'Самовывоз' },
      ]);
      expect(await db.query('SELECT uuid,method_code,enabled,version FROM shop_delivery_option')).toEqual([
        { uuid: pickupLink, method_code: 'pickup', enabled: true, version: '4' },
      ]);
      expect(await db.query('SELECT uuid,pickup_point_uuid,enabled,version FROM shop_pickup_point')).toEqual([
        { uuid: pointLink, pickup_point_uuid: point, enabled: true, version: '7' },
      ]);
      expect(await db.query('SELECT uuid,address,version FROM pickup_point')).toEqual([
        { uuid: point, address: 'Address', version: '9' },
      ]);
      await expect(
        db.query("INSERT INTO delivery_method(code,name) VALUES ('third','Other')"),
      ).rejects.toMatchObject({ driverError: { code: '23514' } });
    } finally {
      if (db?.isInitialized) await db.destroy();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });
});
