import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OutboxWriter } from '@sellgar/outbox';
import { CursorPagination } from '@sellgar/pagination';
import { DataSource, EntityManager } from 'typeorm';

import { CatalogEventsRepository } from '../src/catalog/catalog-events.repository';
import { CarrierService } from '../src/catalog/carrier.service';
import { CarrierPickupPointService } from '../src/catalog/carrier-pickup-point.service';
import { DeliveryMethodService } from '../src/catalog/delivery-method.service';
import { PickupPointService } from '../src/catalog/pickup-point.service';
import { ReceivingOptionsQuery } from '../src/catalog/receiving-options.query';
import { ShopSettingsService } from '../src/catalog/shop-settings.service';
import { CommandRepository } from '../src/common/command.repository';
import { FulfillmentDatabaseOptions } from '../src/database/fulfillment-database.options';
import { ShopProjectionRepository } from '../src/integration/shop/shop-projection.repository';
import { ShopRecoveryService } from '../src/integration/shop/shop-recovery.service';
import { ShopSourceGateway } from '../src/integration/shop/shop-source.gateway';

describe('Fulfillment foundation in isolated PostgreSQL', () => {
  const schema = `fulfillment_test_${randomUUID().replace(/-/g, '')}`;
  const actorUuid = randomUUID();
  let admin: DataSource;
  let db: DataSource;
  let carriers: CarrierService;
  let methods: DeliveryMethodService;
  let carrierPoints: CarrierPickupPointService;
  let pickupPoints: PickupPointService;
  let settings: ShopSettingsService;
  let receiving: ReceivingOptionsQuery;
  let commands: CommandRepository;
  let projections: ShopProjectionRepository;

  function shop(version = 1) {
    return {
      uuid: String(randomUUID()),
      version,
      name: 'Магазин',
      addresses: [{ uuid: String(randomUUID()), type: 'pickup', address: 'Адрес выдачи', comment: null }],
      legalDetails: { privateFieldNotNeededHere: 'must not be projected' },
    };
  }

  function event(snapshot: ReturnType<typeof shop>) {
    return {
      eventUuid: String(randomUUID()),
      producer: 'shop_srv',
      aggregateType: 'shop',
      aggregateId: snapshot.uuid,
      aggregateVersion: snapshot.version,
      eventType: 'shop.updated',
      schemaVersion: 3,
      payload: snapshot,
    };
  }

  beforeAll(async () => {
    const envFile = process.env.FULFILLMENT_TEST_ENV_FILE;
    const env = { ...(envFile ? parseEnv(readFileSync(envFile, 'utf8')) : {}), ...process.env };

    admin = await new DataSource(
      FulfillmentDatabaseOptions.create({ ...env, FULFILLMENT_DATABASE_SCHEMA: 'public' }),
    ).initialize();

    await admin.query(`CREATE SCHEMA "${schema}"`);

    db = await new DataSource(
      FulfillmentDatabaseOptions.create({ ...env, FULFILLMENT_DATABASE_SCHEMA: schema }),
    ).initialize();

    await db.runMigrations();

    commands = new CommandRepository(db);
    const events = new CatalogEventsRepository(
      new OutboxWriter({ producer: 'fulfillment_srv', eventClientToken: 'unused-in-repository-test' }),
    );

    carriers = new CarrierService(
      db,
      commands,
      events,
      new CursorPagination('fulfillment-integration-test-secret-32-bytes'),
    );
    methods = new DeliveryMethodService(db, commands, events);
    const pagination = new CursorPagination('fulfillment-integration-test-secret-32-bytes');
    carrierPoints = new CarrierPickupPointService(db, commands, events, pagination);
    pickupPoints = new PickupPointService(db, commands, events, pagination);
    settings = new ShopSettingsService(db, commands, events, pagination);
    receiving = new ReceivingOptionsQuery(db, pagination);
    projections = new ShopProjectionRepository(db);
  });

  beforeEach(async () => {
    await db.query(`TRUNCATE outbox_event, sync_issue, inbox_event, command_request,
      pickup_point, carrier, delivery_method, shop_address_projection, shop_projection CASCADE`);
    await db.query(`INSERT INTO delivery_method(code, name) VALUES
      ('pickup', 'Самовывоз'), ('shipping', 'Отправка в ПВЗ')`);
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.destroy();
    }

    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });

  it('can migrate an empty schema down and up without synchronize', async () => {
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    expect(
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname=current_schema() AND tablename='carrier'",
      ),
    ).toEqual([]);
    expect(await db.runMigrations()).toHaveLength(3);
    expect(
      (await db.query('SELECT code FROM delivery_method ORDER BY code')).map(
        (row: { code: string }) => row.code,
      ),
    ).toEqual(['pickup', 'shipping']);
  });

  it('rejects ambiguous address identity without advancing the projection or inbox', async () => {
    const snapshot = shop();
    snapshot.addresses.push({ ...snapshot.addresses[0], address: 'Другой адрес с тем же UUID' });
    await expect(projections.apply(event(snapshot))).rejects.toBeInstanceOf(BadRequestException);
    expect(await db.query('SELECT uuid FROM shop_projection')).toHaveLength(0);
    expect(await db.query('SELECT event_uuid FROM inbox_event')).toHaveLength(0);
  });

  it('rejects duplicate address UUIDs even when their spelling differs by case', async () => {
    const snapshot = shop();
    snapshot.addresses.push({ ...snapshot.addresses[0], uuid: snapshot.addresses[0].uuid.toUpperCase() });

    await expect(projections.apply(event(snapshot))).rejects.toBeInstanceOf(BadRequestException);
    expect(await db.query('SELECT uuid FROM shop_projection')).toHaveLength(0);
    expect(await db.query('SELECT event_uuid FROM inbox_event')).toHaveLength(0);
  });

  it('accepts one canonical identity across event metadata and nested snapshots', async () => {
    const snapshot = shop();
    const input = event(snapshot);
    input.aggregateId = snapshot.uuid.toUpperCase();
    input.eventUuid = input.eventUuid.toUpperCase();
    input.payload.addresses[0].uuid = input.payload.addresses[0].uuid.toUpperCase();

    expect((await projections.apply(input)).status).toBe('processed');
    expect((await projections.apply({ ...input, eventUuid: input.eventUuid.toLowerCase() })).status).toBe(
      'ignored',
    );
    expect(await db.query('SELECT uuid FROM shop_projection')).toEqual([{ uuid: snapshot.uuid }]);
    expect(await db.query('SELECT event_uuid FROM inbox_event')).toHaveLength(1);
  });

  it('does not let an older mixed-case snapshot overwrite a newer committed version', async () => {
    const snapshot = shop();
    const upper = snapshot.uuid.toUpperCase();
    const lockOwner = projections as unknown as {
      lock(manager: EntityManager, uuid: string): Promise<bigint>;
    };
    const original = lockOwner.lock.bind(projections);
    let olderRead!: () => void;
    let newerCommitted!: () => void;
    const read = new Promise<void>((resolve) => {
      olderRead = resolve;
    });
    const committed = new Promise<void>((resolve) => {
      newerCommitted = resolve;
    });
    const lock = jest.spyOn(lockOwner, 'lock').mockImplementation(async (manager, uuid) => {
      const version = await original(manager, uuid);

      // Pause a noncanonical lock after its version read to reproduce the former race.
      if (uuid === upper) {
        olderRead();
        await committed;
      }

      return version;
    });
    const older = projections.synchronize({ ...snapshot, uuid: upper, name: 'Older' });

    try {
      await Promise.race([read, older]);
      await projections.synchronize({ ...snapshot, version: 2, name: 'Newer' });
    } finally {
      newerCommitted();
      await older;
      lock.mockRestore();
    }

    expect(await db.query('SELECT source_version, name FROM shop_projection')).toEqual([
      { source_version: '2', name: 'Newer' },
    ]);
  });

  it('schedules never-attempted recovery issues ahead of a repeatedly failing batch', async () => {
    const snapshots = Array.from({ length: 51 }, () => shop(3)).sort((a, b) => a.uuid.localeCompare(b.uuid));
    for (const snapshot of snapshots) await projections.apply(event(snapshot));
    const healthy = snapshots[50];
    const gateway = {
      get: jest.fn(async (uuid: string) => {
        if (uuid !== healthy.uuid) throw new Error('Shop unavailable');
        return healthy;
      }),
      list: jest.fn(async () => ({ items: [], meta: { nextToken: null } })),
    };
    const recovery = new ShopRecoveryService(
      db,
      gateway as unknown as ShopSourceGateway,
      projections,
      new ConfigService(),
    );
    const worker = recovery as unknown as { recover(): Promise<void> };
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    try {
      await worker.recover();
      expect(gateway.get).toHaveBeenCalledTimes(50);
      expect(gateway.get).not.toHaveBeenCalledWith(healthy.uuid);

      await worker.recover();
      expect(gateway.get).toHaveBeenCalledWith(healthy.uuid);
      expect(
        await db.query('SELECT source_version FROM shop_projection WHERE uuid=$1', [healthy.uuid]),
      ).toEqual([{ source_version: '3' }]);
    } finally {
      warn.mockRestore();
    }
  });

  it('executes a repeated create once and rejects changed content under the same key', async () => {
    const input = {
      commandId: randomUUID(),
      actorUuid,
      code: 'carrier_a',
      name: 'Перевозчик',
      enabled: true,
    };
    const results = await Promise.all([carriers.create(input), carriers.create(input)]);

    expect(results[0].uuid).toBe(results[1].uuid);
    expect((await db.query('SELECT * FROM carrier')).length).toBe(1);
    expect((await db.query('SELECT * FROM outbox_event')).length).toBe(1);
    await expect(carriers.create({ ...input, name: 'Другой' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('recognizes the same command after JSON property reordering, including nested objects', async () => {
    const commandId = randomUUID();
    const effect = jest.fn(async () => ({ accepted: true }));
    await commands.execute('test.identity', commandId, { nested: { a: 1, b: 2 }, list: [1, 2] }, effect);
    await commands.execute('test.identity', commandId, { list: [1, 2], nested: { b: 2, a: 1 } }, effect);
    expect(effect).toHaveBeenCalledTimes(1);
    await expect(
      commands.execute('test.identity', commandId, { list: [2, 1], nested: { a: 1, b: 2 } }, effect),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('keeps catalog, receipt and outbox versions exact above the JavaScript safe integer range', async () => {
    const carrier = await carriers.create({
      commandId: randomUUID(),
      actorUuid,
      code: 'post',
      name: 'Почта',
      enabled: true,
    });
    await db.query('UPDATE carrier SET version=$1 WHERE uuid=$2', ['9007199254740993', carrier.uuid]);
    const input = {
      commandId: randomUUID(),
      actorUuid,
      uuid: carrier.uuid,
      expectedVersion: '9007199254740993',
      name: 'Новое имя',
      enabled: false,
    };
    expect((await carriers.update(input)).version).toBe('9007199254740994');
    expect((await carriers.update(input)).version).toBe('9007199254740994');
    const [event] = await db.query(
      'SELECT aggregate_version, payload FROM outbox_event WHERE aggregate_version > $1',
      ['9007199254740992'],
    );
    expect(event.aggregate_version).toBe('9007199254740994');
    expect(event.payload.version).toBe('9007199254740994');
  });

  it('allows only one concurrent update of the same version', async () => {
    const carrier = await carriers.create({
      commandId: randomUUID(),
      actorUuid,
      code: 'carrier_a',
      name: 'Перевозчик',
      enabled: true,
    });
    const request = { uuid: carrier.uuid, actorUuid, expectedVersion: '1', enabled: false };
    const results = await Promise.allSettled([
      carriers.update({ ...request, commandId: randomUUID(), name: 'Первое изменение' }),
      carriers.update({ ...request, commandId: randomUUID(), name: 'Второе изменение' }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await db.query('SELECT version FROM carrier WHERE uuid=$1', [carrier.uuid]))[0].version).toBe(
      '2',
    );
  });

  it('persists method events using their business identity', async () => {
    await methods.update({
      commandId: randomUUID(),
      actorUuid,
      code: 'pickup',
      expectedVersion: '1',
      name: 'Выдача',
      enabled: false,
    });

    const [stored] = await db.query('SELECT aggregate_id, aggregate_version FROM outbox_event');

    expect(stored).toEqual({ aggregate_id: 'pickup', aggregate_version: '2' });
  });

  it('rolls back a command receipt, business effect and outbox together', async () => {
    await expect(
      commands.execute('rollback.test', randomUUID(), {}, async (manager) => {
        await manager.query('UPDATE delivery_method SET enabled=false');
        await manager.query(
          `INSERT INTO outbox_event(uuid,producer,aggregate_type,aggregate_id,
        aggregate_version,event_type,payload) VALUES ($1,'fulfillment_srv','test','test',1,'test','{}')`,
          [randomUUID()],
        );
        throw new Error('Fail before commit');
      }),
    ).rejects.toThrow('Fail before commit');

    expect((await db.query('SELECT * FROM delivery_method WHERE enabled=false')).length).toBe(0);
    expect((await db.query('SELECT * FROM command_request')).length).toBe(0);
    expect((await db.query('SELECT * FROM outbox_event')).length).toBe(0);
  });

  it('paginates carriers without duplicates', async () => {
    for (const code of ['carrier_a', 'carrier_b', 'carrier_c']) {
      await carriers.create({ commandId: randomUUID(), actorUuid, code, name: code, enabled: true });
    }

    const first = await carriers.list({ limit: 2 });
    const second = await carriers.list({ limit: 2, nextToken: first.meta.nextToken! });

    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(new Set([...first.items, ...second.items].map((item) => item.uuid)).size).toBe(3);
    expect(second.meta.nextToken).toBeNull();
  });

  it('ignores duplicate and stale shop events', async () => {
    const snapshot = shop();
    const first = event(snapshot);

    expect((await projections.apply(first)).status).toBe('processed');
    expect((await projections.apply(first)).status).toBe('ignored');
    await projections.synchronize({ ...snapshot, version: 2, name: 'Новое название' });
    expect((await projections.apply(event(snapshot))).status).toBe('ignored');
    expect((await db.query('SELECT name FROM shop_projection WHERE uuid=$1', [snapshot.uuid]))[0].name).toBe(
      'Новое название',
    );
  });

  it('parks a version gap and closes it after authoritative recovery', async () => {
    const snapshot = shop(3);

    expect((await projections.apply(event(snapshot))).status).toBe('parked');
    expect((await db.query('SELECT * FROM shop_projection')).length).toBe(0);

    await projections.synchronize(snapshot);

    expect((await db.query('SELECT source_version FROM shop_projection'))[0].source_version).toBe('3');
    expect((await db.query('SELECT * FROM sync_issue WHERE resolved_at IS NULL')).length).toBe(0);
    expect((await db.query("SELECT * FROM inbox_event WHERE status='parked'")).length).toBe(0);
  });

  it('retains a removed address as unavailable without breaking existing point relations', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    await db.query(
      `INSERT INTO pickup_point(uuid,shop_uuid,address_uuid,name)
      VALUES ($1,$2,$3,'Пункт магазина')`,
      [randomUUID(), snapshot.uuid, snapshot.addresses[0].uuid],
    );

    await projections.synchronize({ ...snapshot, version: 2, addresses: [] });

    expect((await db.query('SELECT present FROM shop_address_projection'))[0].present).toBe(false);
    expect((await db.query('SELECT * FROM pickup_point')).length).toBe(1);
  });

  it('rejects a point linked to an address of another shop at the database boundary', async () => {
    const first = shop();
    const second = shop();
    await projections.synchronize(first);
    await projections.synchronize(second);

    await expect(
      db.query(
        `INSERT INTO pickup_point(uuid,shop_uuid,address_uuid,name)
      VALUES ($1,$2,$3,'Чужой адрес')`,
        [randomUUID(), first.uuid, second.addresses[0].uuid],
      ),
    ).rejects.toMatchObject({ driverError: { code: '23503' } });
  });

  it('stores only the declared shop projection fields in the inbox', async () => {
    await projections.apply(event(shop()));

    const [stored] = await db.query('SELECT payload FROM inbox_event');

    expect(stored.payload).not.toHaveProperty('legalDetails');
  });

  it('distinguishes a missing shop projection from an empty receiving configuration', async () => {
    await expect(receiving.options(randomUUID())).rejects.toMatchObject({ status: 503 });

    const snapshot = shop();
    await projections.synchronize(snapshot);

    expect(await receiving.options(snapshot.uuid)).toEqual([]);
  });

  it('keeps receiving settings independent for different shops', async () => {
    const first = shop();
    const second = shop();
    await projections.synchronize(first);
    await projections.synchronize(second);

    for (const snapshot of [first, second]) {
      await pickupPoints.create({
        commandId: randomUUID(),
        actorUuid,
        shopUuid: snapshot.uuid,
        addressUuid: snapshot.addresses[0].uuid,
        name: 'Самовывоз',
        enabled: true,
        instructions: null,
      });
    }

    const option = await settings.setOption({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: first.uuid,
      methodCode: 'pickup',
      expectedVersion: '0',
      name: 'Получить в магазине',
      enabled: true,
      sortOrder: 0,
    });

    expect((await receiving.options(first.uuid)).map((item) => item.uuid)).toEqual([option.uuid]);
    expect(await receiving.options(second.uuid)).toEqual([]);

    await settings.setOption({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: first.uuid,
      methodCode: 'pickup',
      expectedVersion: '1',
      name: 'Получить в магазине',
      enabled: false,
      sortOrder: 0,
    });

    expect(await receiving.options(first.uuid)).toEqual([]);
    expect((await settings.options({ shopUuid: first.uuid, limit: 50 }))[0].enabled).toBe(false);
  });

  it('allows several pickup points and excludes removed source addresses from customer choices', async () => {
    const snapshot = shop();
    snapshot.addresses.push({ ...snapshot.addresses[0], uuid: randomUUID(), address: 'Второй адрес' });
    await projections.synchronize(snapshot);
    await settings.setOption({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      methodCode: 'pickup',
      expectedVersion: '0',
      name: 'Самовывоз',
      enabled: true,
      sortOrder: 0,
    });

    const points = [];
    for (const address of snapshot.addresses) {
      points.push(
        await pickupPoints.create({
          commandId: randomUUID(),
          actorUuid,
          shopUuid: snapshot.uuid,
          addressUuid: address.uuid,
          name: address.address,
          enabled: true,
          instructions: null,
        }),
      );
    }

    expect((await receiving.pickupPoints({ shopUuid: snapshot.uuid, limit: 50 })).items).toHaveLength(2);

    await projections.synchronize({ ...snapshot, version: 2, addresses: snapshot.addresses.slice(1) });

    expect((await receiving.pickupPoints({ shopUuid: snapshot.uuid, limit: 50 })).items).toHaveLength(1);
    expect((await pickupPoints.list({ shopUuid: snapshot.uuid, limit: 50 })).items).toHaveLength(2);

    await pickupPoints.update({
      commandId: randomUUID(),
      actorUuid,
      uuid: points[0].uuid,
      shopUuid: snapshot.uuid,
      addressUuid: snapshot.addresses[0].uuid,
      expectedVersion: '1',
      name: 'Закрытый пункт',
      enabled: false,
      instructions: null,
    });
  });

  it('rejects a pickup point using another shop address before mutation', async () => {
    const first = shop();
    const second = shop();
    await projections.synchronize(first);
    await projections.synchronize(second);

    await expect(
      pickupPoints.create({
        commandId: randomUUID(),
        actorUuid,
        shopUuid: first.uuid,
        addressUuid: second.addresses[0].uuid,
        name: 'Пункт',
        enabled: true,
        instructions: null,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect((await db.query('SELECT * FROM pickup_point')).length).toBe(0);
  });

  it('offers shipping only when the shop has an enabled carrier with an enabled pickup point', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    await settings.setOption({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      methodCode: 'shipping',
      expectedVersion: '0',
      name: 'Отправка',
      enabled: true,
      sortOrder: 0,
    });

    const carrier = await carriers.create({
      commandId: randomUUID(),
      actorUuid,
      code: 'carrier_a',
      name: 'Перевозчик',
      enabled: true,
    });
    await settings.setCarrier({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      carrierUuid: carrier.uuid,
      enabled: true,
      expectedVersion: '0',
    });

    expect(await receiving.options(snapshot.uuid)).toEqual([]);

    await carrierPoints.create({
      commandId: randomUUID(),
      actorUuid,
      carrierUuid: carrier.uuid,
      code: 'POINT-1',
      name: 'ПВЗ',
      address: 'Адрес ПВЗ',
      enabled: true,
      instructions: null,
    });

    expect((await receiving.options(snapshot.uuid)).map((item) => item.methodCode)).toEqual(['shipping']);

    await settings.setCarrier({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      carrierUuid: carrier.uuid,
      enabled: false,
      expectedVersion: '1',
    });

    expect(await receiving.options(snapshot.uuid)).toEqual([]);
    expect((await carrierPoints.list({ carrierUuid: carrier.uuid, limit: 50 })).items).toHaveLength(1);
  });

  it('handles competing first-time shop configurations without duplicate rows', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    const input = {
      actorUuid,
      shopUuid: snapshot.uuid,
      methodCode: 'pickup' as const,
      expectedVersion: '0',
      name: 'Самовывоз',
      enabled: true,
      sortOrder: 0,
    };

    const results = await Promise.allSettled([
      settings.setOption({ ...input, commandId: randomUUID() }),
      settings.setOption({ ...input, commandId: randomUUID() }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await settings.options({ shopUuid: snapshot.uuid, limit: 50 })).toHaveLength(1);
  });

  it('scopes native pickup point codes to the carrier', async () => {
    const first = await carriers.create({
      commandId: randomUUID(),
      actorUuid,
      code: 'carrier_a',
      name: 'Первый',
      enabled: true,
    });
    const second = await carriers.create({
      commandId: randomUUID(),
      actorUuid,
      code: 'carrier_b',
      name: 'Второй',
      enabled: true,
    });
    const input = {
      actorUuid,
      code: 'POINT-1',
      name: 'ПВЗ',
      address: 'Адрес',
      enabled: true,
      instructions: null,
    };

    await carrierPoints.create({ ...input, commandId: randomUUID(), carrierUuid: first.uuid });
    await carrierPoints.create({ ...input, commandId: randomUUID(), carrierUuid: second.uuid });
    await expect(
      carrierPoints.create({ ...input, commandId: randomUUID(), carrierUuid: first.uuid }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('reads every carrier with a nullable setting scoped to the shop, including disabled carriers', async () => {
    const first = shop(),
      second = shop();
    await projections.synchronize(first);
    await projections.synchronize(second);
    const carrier = await carriers.create({
      commandId: randomUUID(),
      actorUuid,
      code: `c_${randomUUID().replace(/-/g, '')}`,
      name: 'Disabled carrier',
      enabled: false,
    });
    const setting = await settings.setCarrier({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: first.uuid,
      carrierUuid: carrier.uuid,
      expectedVersion: '0',
      enabled: true,
    });
    expect(await settings.carrierSetting({ shopUuid: first.uuid, carrierUuid: carrier.uuid })).toMatchObject({
      carrier: { uuid: carrier.uuid, enabled: false },
      setting: { uuid: setting.uuid, version: '1' },
    });
    expect(await settings.carrierSetting({ shopUuid: second.uuid, carrierUuid: carrier.uuid })).toMatchObject(
      { carrier: { uuid: carrier.uuid }, setting: null },
    );
    const seen = new Set<string>();
    let nextToken: string | undefined;
    let found = false;
    do {
      const page = await settings.carrierSettings({ shopUuid: first.uuid, limit: 2, nextToken });
      for (const item of page.items) {
        expect(seen.has(item.carrier.uuid)).toBe(false);
        seen.add(item.carrier.uuid);
        if (item.carrier.uuid === carrier.uuid) {
          found = true;
          expect(item.setting?.uuid).toBe(setting.uuid);
        }
      }
      if (page.meta.nextToken) {
        await expect(
          settings.carrierSettings({ shopUuid: second.uuid, limit: 2, nextToken: page.meta.nextToken }),
        ).rejects.toBeInstanceOf(BadRequestException);
      }
      nextToken = page.meta.nextToken ?? undefined;
    } while (nextToken);
    expect(found).toBe(true);
  });

  it('requires the shop projection for carrier-setting reads and rejects an unknown carrier', async () => {
    const snapshot = shop();
    await expect(settings.carrierSettings({ shopUuid: snapshot.uuid, limit: 10 })).rejects.toMatchObject({
      status: 503,
    });
    await projections.synchronize(snapshot);
    await expect(
      settings.carrierSetting({ shopUuid: snapshot.uuid, carrierUuid: randomUUID() }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('retains the linked address in pickup-point list and detail after its removal in Shop', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    const point = await pickupPoints.create({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      addressUuid: snapshot.addresses[0].uuid,
      name: 'Point',
      enabled: true,
      instructions: null,
    });
    await projections.synchronize({ ...snapshot, version: 2, addresses: [] });
    const details = await pickupPoints.get(point.uuid, snapshot.uuid);
    expect(details.address).toMatchObject({ uuid: point.addressUuid, present: false, sourceVersion: '1' });
    const page = await pickupPoints.list({ shopUuid: snapshot.uuid, limit: 10 });
    expect(page.items[0].address).toMatchObject({ uuid: point.addressUuid, present: false });
    await expect(pickupPoints.get(point.uuid, randomUUID())).rejects.toMatchObject({ status: 404 });
  });
});
