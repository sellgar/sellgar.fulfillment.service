import { BadGatewayException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

import { ShopProjectionRepository } from './shop-projection.repository';
import { ShopRecoveryService } from './shop-recovery.service';
import { ShopSourceGateway } from './shop-source.gateway';

describe('Shop recovery scheduling', () => {
  const failed = '00000000-0000-4000-8000-000000000001';
  const healthy = '00000000-0000-4000-8000-000000000002';
  const source = { query: jest.fn() };
  const gateway = { get: jest.fn(), list: jest.fn() };
  const projections = { synchronize: jest.fn() };
  let service: ShopRecoveryService;
  let warn: jest.SpyInstance;

  function create(bootstrap = false) {
    service = new ShopRecoveryService(
      source as unknown as DataSource,
      gateway as unknown as ShopSourceGateway,
      projections as unknown as ShopProjectionRepository,
      new ConfigService({
        FULFILLMENT_BOOTSTRAP_ON_START: String(bootstrap),
        FULFILLMENT_RECOVERY_INTERVAL_MS: 5000,
      }),
    );
    service.start();
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    source.query.mockImplementation(async (sql: string) =>
      sql.includes('SELECT ie.aggregate_uuid')
        ? [{ aggregate_uuid: failed }, { aggregate_uuid: healthy }]
        : [],
    );
    gateway.get.mockImplementation(async (uuid: string) => ({
      uuid,
      version: '2',
      name: 'Shop',
      addresses: [],
    }));
  });

  afterEach(async () => {
    await service?.onModuleDestroy();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('continues with another shop after one source fails and retries only on the next cycle', async () => {
    gateway.get.mockImplementation(async (uuid: string) => {
      if (uuid === failed) throw new Error('Source unavailable');
      return { uuid, version: '2', name: 'Shop', addresses: [] };
    });
    create();
    await jest.advanceTimersByTimeAsync(0);

    expect(gateway.get.mock.calls.map(([uuid]) => uuid)).toEqual([failed, healthy]);
    expect(projections.synchronize).toHaveBeenCalledWith(expect.objectContaining({ uuid: healthy }));
    await jest.advanceTimersByTimeAsync(4999);
    expect(gateway.get).toHaveBeenCalledTimes(2);

    gateway.get.mockImplementation(async (uuid: string) => ({
      uuid,
      version: '2',
      name: 'Shop',
      addresses: [],
    }));
    await jest.advanceTimersByTimeAsync(1);
    expect(projections.synchronize).toHaveBeenCalledWith(expect.objectContaining({ uuid: failed }));
  });

  it('recovers known issues even while bootstrap remains unavailable', async () => {
    gateway.list.mockRejectedValue(new Error('List unavailable'));
    create(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(projections.synchronize).toHaveBeenCalledTimes(2);
    expect(gateway.list).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(5000);
    expect(projections.synchronize).toHaveBeenCalledTimes(4);
    expect(gateway.list).toHaveBeenCalledTimes(2);
  });

  it('continues a bootstrap page after an invalid shop and retries the incomplete bootstrap', async () => {
    source.query.mockResolvedValue([]);
    gateway.list.mockResolvedValue({
      items: [{ uuid: failed }, { uuid: healthy }],
      meta: { nextToken: null },
    });
    projections.synchronize.mockImplementation(async ({ uuid }: { uuid: string }) => {
      if (uuid === failed) throw new Error('Invalid source snapshot');
    });
    create(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(projections.synchronize.mock.calls.map(([shop]) => shop.uuid)).toEqual([failed, healthy]);

    await jest.advanceTimersByTimeAsync(5000);
    expect(gateway.list).toHaveBeenCalledTimes(2);
  });

  it('does not apply a response belonging to another shop', async () => {
    gateway.get.mockResolvedValue({ uuid: healthy });
    create();
    await jest.advanceTimersByTimeAsync(0);
    expect(projections.synchronize).toHaveBeenCalledTimes(1);
    expect(projections.synchronize).toHaveBeenCalledWith({ uuid: healthy });
  });

  it('logs the safe cause and shop context without logging upstream payloads', async () => {
    gateway.get.mockRejectedValue(
      new BadGatewayException('Unavailable', {
        cause: { statusCode: 404, message: 'private-contact-payload' },
      }),
    );
    create();
    await jest.advanceTimersByTimeAsync(0);

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'shop', shopUuid: failed, statusCode: 404 }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('private-contact-payload');
  });

  it('does not overlap cycles or start a new cycle during shutdown', async () => {
    let release!: (value: object) => void;
    gateway.get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    create();
    await jest.advanceTimersByTimeAsync(15000);
    expect(gateway.get).toHaveBeenCalledTimes(1);

    const stopped = service.onModuleDestroy();
    release({ uuid: failed });
    await stopped;
    await jest.advanceTimersByTimeAsync(15000);
    expect(gateway.get).toHaveBeenCalledTimes(1);
  });
});
