import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { DataSource } from 'typeorm';

import { FulfillmentDatabaseOptions } from '../src/database/fulfillment-database.options';
import { FulfillmentFoundation1797630000000 } from '../src/database/migrations/1797630000000-fulfillment-foundation';
import { ReceivingOptions1797630001000 } from '../src/database/migrations/1797630001000-receiving-options';
import { ProjectionRecoveryScheduling1797630002000 } from '../src/database/migrations/1797630002000-projection-recovery-scheduling';

describe('Independent receiving catalogs migration', () => {
  it('preserves point identities and addresses while removing both ownership dependencies', async () => {
    const schema = `receiving_migration_${randomUUID().replace(/-/g, '')}`;
    const file = process.env.FULFILLMENT_TEST_ENV_FILE;
    const env = { ...(file ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env };
    const options = FulfillmentDatabaseOptions.create({ ...env, FULFILLMENT_DATABASE_SCHEMA: schema });
    const admin = await new DataSource(
      FulfillmentDatabaseOptions.create({ ...env, FULFILLMENT_DATABASE_SCHEMA: 'public' }),
    ).initialize();
    let db: DataSource | undefined;
    const shop = randomUUID(),
      address = randomUUID(),
      carrier = randomUUID(),
      ownPoint = randomUUID(),
      sharedPoint = randomUUID();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      db = await new DataSource({
        ...options,
        migrations: [
          FulfillmentFoundation1797630000000,
          ReceivingOptions1797630001000,
          ProjectionRecoveryScheduling1797630002000,
        ],
      }).initialize();
      await db.runMigrations();
      await db.query("INSERT INTO shop_projection(uuid,name,source_version) VALUES ($1,'Shop',1)", [shop]);
      await db.query(
        "INSERT INTO shop_address_projection(uuid,shop_uuid,type,address,present,source_version) VALUES ($1,$2,'pickup','Shop point address',true,1)",
        [address, shop],
      );
      await db.query(
        "INSERT INTO pickup_point(uuid,shop_uuid,address_uuid,name,enabled,version) VALUES ($1,$2,$3,'First point',true,7)",
        [ownPoint, shop, address],
      );
      await db.query("INSERT INTO carrier(uuid,code,name) VALUES ($1,'legacy','Legacy carrier')", [carrier]);
      await db.query(
        "INSERT INTO carrier_pickup_point(uuid,carrier_uuid,code,name,address,enabled,version) VALUES ($1,$2,'OLD','Second point','Independent address',true,9)",
        [sharedPoint, carrier],
      );
      await db.destroy();
      db = await new DataSource(options).initialize();
      expect(await db.runMigrations()).toHaveLength(3);
      const points = await db.query('SELECT uuid,address,version FROM pickup_point ORDER BY name');
      expect(points).toEqual([
        { uuid: ownPoint, address: 'Shop point address', version: '7' },
        { uuid: sharedPoint, address: 'Independent address', version: '9' },
      ]);
      expect(await db.query('SELECT shop_uuid,pickup_point_uuid,enabled FROM shop_pickup_point')).toEqual([
        { shop_uuid: shop, pickup_point_uuid: ownPoint, enabled: true },
      ]);
      expect(
        await db.query(
          "SELECT tablename FROM pg_tables WHERE schemaname=current_schema() AND tablename IN ('carrier','shop_carrier','carrier_pickup_point','shop_address_projection')",
        ),
      ).toEqual([]);
      await expect(db.undoLastMigration()).rejects.toThrow('cannot be restored automatically');
    } finally {
      if (db?.isInitialized) await db.destroy();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });
});
