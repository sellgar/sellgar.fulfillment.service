import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { instanceToPlain } from 'class-transformer';
import { DataSource, EntityManager } from 'typeorm';

import { checkedEntity } from '../../common/entity-check';
import { ShopEventDto } from './shop-event.dto';
import { ShopSnapshotDto } from './shop-snapshot.dto';

type ProjectionResult = 'processed' | 'ignored' | 'parked';

@Injectable()
export class ShopProjectionRepository {
  constructor(@InjectDataSource() private readonly source: DataSource) {}

  async apply(input: unknown): Promise<{ uuid: string; status: ProjectionResult }> {
    const event = await checkedEntity(ShopEventDto, input);

    if (
      !event.payload ||
      event.aggregateId !== event.payload.uuid ||
      event.aggregateVersion !== event.payload.version
    ) {
      throw new ConflictException('Shop event scope does not match its payload');
    }

    return this.source.transaction(async (manager) => {
      const current = await this.lock(manager, event.aggregateId);
      const [seen] = await manager.query('SELECT status FROM inbox_event WHERE event_uuid=$1', [
        event.eventUuid,
      ]);

      if (seen && seen.status !== 'parked') {
        return { uuid: event.aggregateId, status: 'ignored' };
      }

      const incoming = BigInt(event.aggregateVersion);
      const status: ProjectionResult =
        incoming <= current ? 'ignored' : incoming === current + 1n ? 'processed' : 'parked';

      await manager.query(
        `INSERT INTO inbox_event(event_uuid, producer, aggregate_type, aggregate_uuid,
          aggregate_version, event_type, schema_version, payload, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT(event_uuid) DO UPDATE SET status=EXCLUDED.status`,
        [
          event.eventUuid,
          event.producer,
          event.aggregateType,
          event.aggregateId,
          event.aggregateVersion,
          event.eventType,
          event.schemaVersion,
          JSON.stringify(instanceToPlain(event.payload)),
          status,
        ],
      );

      if (status === 'parked') {
        await manager.query(
          `INSERT INTO sync_issue(event_uuid, reason, expected_version) VALUES ($1,'version_gap',$2)
          ON CONFLICT(event_uuid) DO NOTHING`,
          [event.eventUuid, String(current + 1n)],
        );
      } else {
        if (status === 'processed') {
          await this.write(manager, event.payload);
        }

        await this.covered(manager, event.aggregateId, String(incoming > current ? incoming : current));
      }

      return { uuid: event.aggregateId, status };
    });
  }

  async synchronize(input: unknown): Promise<void> {
    const shop = await checkedEntity(ShopSnapshotDto, input);

    await this.source.transaction(async (manager) => {
      const current = await this.lock(manager, shop.uuid);

      if (BigInt(shop.version) > current) {
        await this.write(manager, shop);
      }

      await this.covered(manager, shop.uuid, String(BigInt(shop.version) > current ? shop.version : current));
    });
  }

  private async lock(manager: EntityManager, uuid: string): Promise<bigint> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`shop_srv:shop:${uuid}`]);

    const [current] = await manager.query('SELECT source_version FROM shop_projection WHERE uuid=$1', [uuid]);

    return BigInt(current?.source_version ?? 0);
  }

  private async write(manager: EntityManager, shop: ShopSnapshotDto): Promise<void> {
    await manager.query(
      `INSERT INTO shop_projection(uuid, name, source_version) VALUES ($1,$2,$3)
      ON CONFLICT(uuid) DO UPDATE SET name=EXCLUDED.name,
        source_version=EXCLUDED.source_version, synced_at=now()`,
      [shop.uuid, shop.name, shop.version],
    );

    await manager.query('UPDATE shop_address_projection SET present=false WHERE shop_uuid=$1', [shop.uuid]);

    for (const address of shop.addresses) {
      const rows = await manager.query(
        `INSERT INTO shop_address_projection(uuid, shop_uuid, type, address, comment, present, source_version)
        VALUES ($1,$2,$3,$4,$5,true,$6)
        ON CONFLICT(uuid) DO UPDATE SET type=EXCLUDED.type, address=EXCLUDED.address,
          comment=EXCLUDED.comment, present=true, source_version=EXCLUDED.source_version
        WHERE shop_address_projection.shop_uuid=EXCLUDED.shop_uuid RETURNING uuid`,
        [address.uuid, shop.uuid, address.type, address.address, address.comment ?? null, shop.version],
      );

      if (rows.length !== 1) {
        throw new ConflictException('Shop address belongs to another shop');
      }
    }
  }

  private async covered(manager: EntityManager, uuid: string, version: string): Promise<void> {
    await manager.query(
      `UPDATE inbox_event SET status=CASE WHEN status='parked' THEN 'ignored' ELSE status END,
        processed_at=COALESCE(processed_at, now())
      WHERE producer='shop_srv' AND aggregate_type='shop' AND aggregate_uuid=$1 AND aggregate_version<=$2`,
      [uuid, version],
    );

    await manager.query(
      `UPDATE sync_issue si SET resolved_at=now() FROM inbox_event ie
      WHERE ie.event_uuid=si.event_uuid AND ie.producer='shop_srv' AND ie.aggregate_type='shop'
        AND ie.aggregate_uuid=$1 AND ie.aggregate_version<=$2 AND si.resolved_at IS NULL`,
      [uuid, version],
    );
  }
}
