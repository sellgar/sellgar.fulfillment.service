import { randomUUID } from 'node:crypto';

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination, CursorQueryDto } from '@sellgar/pagination';
import { DataSource } from 'typeorm';

import { CommandRepository } from '../common/command.repository';
import { checkedVersion } from '../common/version';
import { CatalogEventsRepository } from './catalog-events.repository';
import { CreatePickupPointDto } from './dto/create-pickup-point.dto';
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

  async get(uuid: string): Promise<PickupPointModel> {
    const entity = await this.source.getRepository(PickupPointModel).findOneBy({ uuid });
    if (!entity) throw new NotFoundException('PickupPoint not found');
    return entity;
  }

  list(input: CursorQueryDto) {
    const query = this.source.getRepository(PickupPointModel).createQueryBuilder('point');

    return this.pagination.read(query, input, {
      scope: 'fulfillment.pickupPoint.list.v2',
      filters: {},
      order: [{ expression: 'point.uuid', direction: 'ASC', type: 'uuid' }],
    });
  }

  create(input: CreatePickupPointDto): Promise<PickupPointModel> {
    return this.commands.execute('pickup_point.create', input.commandId, input, async (manager) => {
      const point = manager.create(PickupPointModel, {
        uuid: randomUUID(),
        address: input.address,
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
        where: { uuid: input.uuid },
        lock: { mode: 'pessimistic_write' },
      });

      if (!point) {
        throw new NotFoundException('Pickup point not found');
      }

      if (point.version !== input.expectedVersion) {
        throw new ConflictException('Pickup point version conflict');
      }

      point.address = input.address;
      point.name = input.name;
      point.instructions = input.instructions ?? null;
      point.enabled = input.enabled;
      point.version = String(BigInt(point.version) + 1n);

      await manager.save(point);
      await this.events.changed(manager, 'pickup_point', point, input.actorUuid);

      return point;
    });
  }
}
