import { randomUUID } from 'node:crypto';

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination } from '@sellgar/pagination';
import { DataSource, EntityManager } from 'typeorm';

import { CommandRepository } from '../common/command.repository';
import { checkedVersion } from '../common/version';
import { ShopAddressProjectionModel } from '../integration/shop/shop-address-projection.model';
import { CatalogEventsRepository } from './catalog-events.repository';
import { CreatePickupPointDto } from './dto/create-pickup-point.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { UpdatePickupPointDto } from './dto/update-pickup-point.dto';
import { PickupPointModel } from './pickup-point.model';

@Injectable()
export class PickupPointService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly commands: CommandRepository,
    private readonly events: CatalogEventsRepository,
    private readonly pagination: CursorPagination,
  ) {}

  async get(uuid: string, shopUuid: string): Promise<PickupPointModel> {
    const entity = await this.source
      .getRepository(PickupPointModel)
      .findOne({ where: { uuid, shopUuid }, relations: { address: true } });
    if (!entity) throw new NotFoundException('PickupPoint not found');
    return entity;
  }

  list(input: ShopQueryDto) {
    const query = this.source
      .getRepository(PickupPointModel)
      .createQueryBuilder('point')
      .leftJoinAndSelect('point.address', 'address')
      .where('point.shopUuid=:shopUuid', { shopUuid: input.shopUuid });

    return this.pagination.read(query, input, {
      scope: 'fulfillment.pickupPoint.list',
      filters: { shopUuid: input.shopUuid },
      order: [{ expression: 'point.uuid', direction: 'ASC', type: 'uuid' }],
    });
  }

  addresses(input: ShopQueryDto) {
    const query = this.source
      .getRepository(ShopAddressProjectionModel)
      .createQueryBuilder('address')
      .where("address.shopUuid=:shopUuid AND address.type='pickup'", { shopUuid: input.shopUuid });

    return this.pagination.read(query, input, {
      scope: 'fulfillment.shop.addresses',
      filters: { shopUuid: input.shopUuid },
      order: [{ expression: 'address.uuid', direction: 'ASC', type: 'uuid' }],
    });
  }

  create(input: CreatePickupPointDto): Promise<PickupPointModel> {
    return this.commands.execute('pickup_point.create', input.commandId, input, async (manager) => {
      await this.assertAddress(manager, input.shopUuid, input.addressUuid);

      const point = manager.create(PickupPointModel, {
        uuid: randomUUID(),
        shopUuid: input.shopUuid,
        addressUuid: input.addressUuid,
        name: input.name,
        instructions: input.instructions ?? null,
        enabled: input.enabled,
        version: '1',
      });

      await manager.save(point);
      await this.events.changed(manager, 'pickup_point', point, input.actorUuid);

      return point;
    });
  }

  update(input: UpdatePickupPointDto): Promise<PickupPointModel> {
    checkedVersion(input.expectedVersion);

    return this.commands.execute('pickup_point.update', input.commandId, input, async (manager) => {
      const point = await manager.findOne(PickupPointModel, {
        where: { uuid: input.uuid, shopUuid: input.shopUuid },
        lock: { mode: 'pessimistic_write' },
      });

      if (!point) {
        throw new NotFoundException('Pickup point not found');
      }

      if (point.version !== input.expectedVersion) {
        throw new ConflictException('Pickup point version conflict');
      }

      if (input.enabled || input.addressUuid !== point.addressUuid) {
        await this.assertAddress(manager, input.shopUuid, input.addressUuid);
      }

      point.addressUuid = input.addressUuid;
      point.name = input.name;
      point.instructions = input.instructions ?? null;
      point.enabled = input.enabled;
      point.version = String(BigInt(point.version) + 1n);

      await manager.save(point);
      await this.events.changed(manager, 'pickup_point', point, input.actorUuid);

      return point;
    });
  }

  private async assertAddress(manager: EntityManager, shopUuid: string, uuid: string): Promise<void> {
    const address = await manager.findOne(ShopAddressProjectionModel, {
      where: { uuid, shopUuid },
      lock: { mode: 'pessimistic_read' },
    });

    if (!address || !address.present || address.type !== 'pickup') {
      throw new ConflictException('Shop does not confirm this pickup address');
    }
  }
}
