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
  let methods: DeliveryMethodService;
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

    const pagination = new CursorPagination('fulfillment-integration-test-secret-32-bytes');
    methods = new DeliveryMethodService(db, commands, events, pagination);
    pickupPoints = new PickupPointService(db, commands, events, pagination);
    settings = new ShopSettingsService(db, commands, events, pagination);
    receiving = new ReceivingOptionsQuery(db, pagination);
    projections = new ShopProjectionRepository(db);
  });

  beforeEach(async () => {
    await db.query(`TRUNCATE outbox_event, sync_issue, inbox_event, command_request,
      pickup_point, delivery_method, shop_projection CASCADE`);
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
      address: 'Адрес',
      instructions: null,
      name: 'Перевозчик',
      enabled: true,
    };
    const results = await Promise.all([pickupPoints.create(input), pickupPoints.create(input)]);

    expect(results[0].uuid).toBe(results[1].uuid);
    expect((await db.query('SELECT * FROM pickup_point')).length).toBe(1);
    expect((await db.query('SELECT * FROM outbox_event')).length).toBe(1);
    await expect(pickupPoints.create({ ...input, name: 'Другой' })).rejects.toBeInstanceOf(ConflictException);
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
    const point = await pickupPoints.create({
      commandId: randomUUID(),
      actorUuid,
      address: 'Адрес',
      instructions: null,
      name: 'Почта',
      enabled: true,
    });
    await db.query('UPDATE pickup_point SET version=$1 WHERE uuid=$2', ['9007199254740993', point.uuid]);
    const input = {
      commandId: randomUUID(),
      actorUuid,
      uuid: point.uuid,
      expectedVersion: '9007199254740993',
      name: 'Новое имя',
      address: 'Новый адрес',
      instructions: null,
      enabled: false,
    };
    expect((await pickupPoints.update(input)).version).toBe('9007199254740994');
    expect((await pickupPoints.update(input)).version).toBe('9007199254740994');
    const [event] = await db.query(
      'SELECT aggregate_version, payload FROM outbox_event WHERE aggregate_version > $1',
      ['9007199254740992'],
    );
    expect(event.aggregate_version).toBe('9007199254740994');
    expect(event.payload.version).toBe('9007199254740994');
  });

  it('allows only one concurrent update of the same version', async () => {
    const point = await pickupPoints.create({
      commandId: randomUUID(),
      actorUuid,
      address: 'Адрес',
      instructions: null,
      name: 'Перевозчик',
      enabled: true,
    });
    const request = {
      uuid: point.uuid,
      actorUuid,
      expectedVersion: '1',
      enabled: false,
      address: 'Адрес',
      instructions: null,
    };
    const results = await Promise.allSettled([
      pickupPoints.update({ ...request, commandId: randomUUID(), name: 'Первое изменение' }),
      pickupPoints.update({ ...request, commandId: randomUUID(), name: 'Второе изменение' }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await db.query('SELECT version FROM pickup_point WHERE uuid=$1', [point.uuid]))[0].version).toBe(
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

  it('paginates pickup points without duplicates', async () => {
    for (const name of ['A', 'B', 'C']) {
      await pickupPoints.create({
        commandId: randomUUID(),
        actorUuid,
        address: name,
        name,
        enabled: true,
        instructions: null,
      });
    }

    const first = await pickupPoints.list({ limit: 2 });
    const second = await pickupPoints.list({ limit: 2, nextToken: first.meta.nextToken! });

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

  it('stores only the declared shop projection fields in the inbox', async () => {
    await projections.apply(event(shop()));

    const [stored] = await db.query('SELECT payload FROM inbox_event');

    expect(stored.payload).not.toHaveProperty('legalDetails');
  });

  it('distinguishes a missing shop projection from an empty receiving configuration', async () => {
    await expect(receiving.options({ shopUuid: randomUUID(), limit: 50 })).rejects.toMatchObject({
      status: 503,
    });

    const snapshot = shop();
    await projections.synchronize(snapshot);

    expect((await receiving.options({ shopUuid: snapshot.uuid, limit: 50 })).items).toEqual([]);
  });

  it('creates methods freely and exposes their shared name without per-shop copies', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    const method = await methods.create({
      commandId: randomUUID(),
      actorUuid,
      name: 'Получить у стойки',
      enabled: true,
    });
    await settings.setOption({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      methodCode: method.code,
      expectedVersion: '0',
      enabled: true,
    });
    expect((await receiving.options({ shopUuid: snapshot.uuid, limit: 50 })).items).toMatchObject([
      { name: method.name, methodCode: method.code },
    ]);
    await methods.update({
      commandId: randomUUID(),
      actorUuid,
      code: method.code,
      expectedVersion: '1',
      name: 'Новое название',
      enabled: true,
    });
    expect((await receiving.options({ shopUuid: snapshot.uuid, limit: 50 })).items[0].name).toBe(
      'Новое название',
    );
  });

  it('connects one independent point to two shops and disables only one relation', async () => {
    const first = shop(),
      second = shop();
    await projections.synchronize(first);
    await projections.synchronize(second);
    const point = await pickupPoints.create({
      commandId: randomUUID(),
      actorUuid,
      name: 'Общий ПВЗ',
      address: 'Собственный адрес',
      enabled: true,
      instructions: null,
    });
    for (const snapshot of [first, second]) {
      await settings.setPickupPoint({
        commandId: randomUUID(),
        actorUuid,
        shopUuid: snapshot.uuid,
        pickupPointUuid: point.uuid,
        expectedVersion: '0',
        enabled: true,
      });
      await settings.setOption({
        commandId: randomUUID(),
        actorUuid,
        shopUuid: snapshot.uuid,
        methodCode: 'shipping',
        expectedVersion: '0',
        enabled: true,
      });
    }
    expect((await receiving.pickupPoints({ shopUuid: first.uuid, limit: 50 })).items[0]).toMatchObject({
      uuid: point.uuid,
      address: 'Собственный адрес',
    });
    const command = {
      commandId: randomUUID(),
      actorUuid,
      shopUuid: first.uuid,
      pickupPointUuid: point.uuid,
      expectedVersion: '1',
      enabled: false,
    };
    await settings.setPickupPoint(command);
    await settings.setPickupPoint(command);
    expect((await receiving.pickupPoints({ shopUuid: first.uuid, limit: 50 })).items).toEqual([]);
    expect((await receiving.pickupPoints({ shopUuid: second.uuid, limit: 50 })).items).toHaveLength(1);
    expect((await receiving.options({ shopUuid: first.uuid, limit: 50 })).items).toHaveLength(1);
    await projections.synchronize({ ...second, version: 2, addresses: [] });
    expect((await receiving.pickupPoints({ shopUuid: second.uuid, limit: 50 })).items[0].address).toBe(
      'Собственный адрес',
    );
  });

  it('keeps global disabled state separate from shop configuration and checks cursor scope', async () => {
    const first = shop(),
      second = shop();
    await projections.synchronize(first);
    await projections.synchronize(second);
    const points = [];
    for (const name of ['A', 'B', 'C'])
      points.push(
        await pickupPoints.create({
          commandId: randomUUID(),
          actorUuid,
          name,
          address: name,
          enabled: false,
          instructions: null,
        }),
      );
    const point = points[0];
    await settings.setPickupPoint({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: first.uuid,
      pickupPointUuid: point.uuid,
      expectedVersion: '0',
      enabled: true,
    });
    expect((await settings.pickupPointSetting(first.uuid, point.uuid)).setting?.enabled).toBe(true);
    expect((await settings.pickupPointSetting(second.uuid, point.uuid)).setting).toBeNull();
    expect((await receiving.pickupPoints({ shopUuid: first.uuid, limit: 50 })).items).toHaveLength(0);
    const page = await settings.pickupPointSettings({ shopUuid: first.uuid, limit: 2 });
    expect(page.items).toHaveLength(2);
    await expect(
      settings.pickupPointSettings({ shopUuid: second.uuid, limit: 2, nextToken: page.meta.nextToken! }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows only one concurrent first connection and enforces foreign keys', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    const point = await pickupPoints.create({
      commandId: randomUUID(),
      actorUuid,
      name: 'Пункт',
      address: 'Адрес',
      enabled: true,
      instructions: null,
    });
    const input = {
      actorUuid,
      shopUuid: snapshot.uuid,
      pickupPointUuid: point.uuid,
      expectedVersion: '0',
      enabled: true,
    };
    const results = await Promise.allSettled([
      settings.setPickupPoint({ ...input, commandId: randomUUID() }),
      settings.setPickupPoint({ ...input, commandId: randomUUID() }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await settings.pickupPointSettings({ shopUuid: snapshot.uuid, limit: 50 })).items[0].setting?.enabled,
    ).toBe(true);
    await expect(
      settings.setPickupPoint({ ...input, commandId: randomUUID(), pickupPointUuid: randomUUID() }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      db.query('INSERT INTO shop_pickup_point(uuid, shop_uuid, pickup_point_uuid) VALUES ($1,$2,$3)', [
        randomUUID(),
        snapshot.uuid,
        randomUUID(),
      ]),
    ).rejects.toMatchObject({ driverError: { code: '23503' } });
  });

  it('stores only minimal shop facts and has no carrier or address-projection tables', async () => {
    await projections.apply(event(shop()));
    const [stored] = await db.query('SELECT payload FROM inbox_event');
    expect(stored.payload).not.toHaveProperty('addresses');
    expect(stored.payload).not.toHaveProperty('legalDetails');
    expect(
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname=current_schema() AND tablename IN ('carrier','carrier_pickup_point','shop_carrier','shop_address_projection')",
      ),
    ).toEqual([]);
  });
  it('saves 50 methods and 50 points atomically and replays one receipt without new events', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    const codes = Array.from({ length: 50 }, () => randomUUID());
    const pointUuids = Array.from({ length: 50 }, () => randomUUID());
    for (let index = 0; index < 50; index++) {
      await db.query('INSERT INTO delivery_method(code,name,enabled,version) VALUES ($1,$2,true,1)', [
        codes[index],
        `Способ ${index}`,
      ]);
      await db.query('INSERT INTO pickup_point(uuid,name,address,enabled,version) VALUES ($1,$2,$3,true,1)', [
        pointUuids[index],
        `ПВЗ ${index}`,
        `Адрес ${index}`,
      ]);
    }
    const input = {
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      methods: codes.map((methodCode) => ({ methodCode, expectedVersion: '0', enabled: true })),
      pickupPoints: pointUuids.map((pickupPointUuid) => ({
        pickupPointUuid,
        expectedVersion: '0',
        enabled: true,
      })),
    };
    const result = await settings.save(input);
    expect(result.methods).toHaveLength(50);
    expect(result.pickupPoints).toHaveLength(50);
    const before = await db.query('SELECT count(*)::int AS count FROM outbox_event');
    expect(JSON.parse(JSON.stringify(await settings.save(input)))).toEqual(
      JSON.parse(JSON.stringify(result)),
    );
    expect(await db.query('SELECT count(*)::int AS count FROM outbox_event')).toEqual(before);
    expect(
      await db.query(
        "SELECT count(*)::int AS count FROM command_request WHERE command_type='shop_settings.save'",
      ),
    ).toEqual([{ count: 1 }]);
    await expect(settings.save({ ...input, pickupPoints: [] })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rolls back every link, event and receipt when a later member conflicts', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    const point = await pickupPoints.create({
      commandId: randomUUID(),
      actorUuid,
      name: 'ПВЗ',
      address: 'Адрес',
      enabled: true,
      instructions: null,
    });
    const pointLink = await settings.setPickupPoint({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      pickupPointUuid: point.uuid,
      expectedVersion: '0',
      enabled: true,
    });
    const command = {
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      methods: [{ methodCode: 'pickup', expectedVersion: '0', enabled: true }],
      pickupPoints: [{ pickupPointUuid: point.uuid, expectedVersion: '0', enabled: false }],
    };
    const before = await db.query('SELECT count(*)::int AS count FROM outbox_event');
    await expect(settings.save(command)).rejects.toBeInstanceOf(ConflictException);
    expect(await db.query('SELECT count(*)::int AS count FROM shop_delivery_option')).toEqual([{ count: 0 }]);
    expect((await settings.pickupPointSetting(snapshot.uuid, point.uuid)).setting).toMatchObject({
      enabled: true,
      version: pointLink.version,
    });
    expect(await db.query('SELECT count(*)::int AS count FROM outbox_event')).toEqual(before);
    expect(
      await db.query('SELECT command_id FROM command_request WHERE command_id=$1', [command.commandId]),
    ).toEqual([]);
  });

  it('serializes competing batch saves and leaves unrelated links unchanged', async () => {
    const snapshot = shop();
    await projections.synchronize(snapshot);
    await settings.setOption({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      methodCode: 'shipping',
      expectedVersion: '0',
      enabled: true,
    });
    const input = {
      actorUuid,
      shopUuid: snapshot.uuid,
      methods: [{ methodCode: 'pickup', expectedVersion: '0', enabled: true }],
      pickupPoints: [],
    };
    const results = await Promise.allSettled([
      settings.save({ ...input, commandId: randomUUID() }),
      settings.save({ ...input, commandId: randomUUID() }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await settings.methodSetting(snapshot.uuid, 'shipping')).setting).toMatchObject({
      enabled: true,
      version: '1',
    });
  });

  it('summarizes connections in one bounded request and distinguishes a missing projection', async () => {
    const snapshot = shop(),
      missing = randomUUID();
    await projections.synchronize(snapshot);
    const point = await pickupPoints.create({
      commandId: randomUUID(),
      actorUuid,
      name: 'Общий ПВЗ',
      address: 'Адрес',
      enabled: false,
      instructions: null,
    });
    await settings.setPickupPoint({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      pickupPointUuid: point.uuid,
      expectedVersion: '0',
      enabled: true,
    });
    await settings.setOption({
      commandId: randomUUID(),
      actorUuid,
      shopUuid: snapshot.uuid,
      methodCode: 'pickup',
      expectedVersion: '0',
      enabled: true,
    });
    expect(await settings.summaries([snapshot.uuid, missing])).toEqual([
      {
        shopUuid: snapshot.uuid,
        ready: true,
        methodCount: 1,
        methodNames: ['Самовывоз'],
        pointCount: 1,
        pointNames: ['Общий ПВЗ'],
      },
      { shopUuid: missing, ready: false, methodCount: 0, methodNames: [], pointCount: 0, pointNames: [] },
    ]);
    expect((await receiving.pickupPoints({ shopUuid: snapshot.uuid, limit: 50 })).items).toHaveLength(0);
  });
});
