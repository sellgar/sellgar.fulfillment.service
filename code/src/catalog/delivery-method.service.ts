import { randomUUID } from 'node:crypto';

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination, CursorQueryDto } from '@sellgar/pagination';
import { DataSource } from 'typeorm';

import { CommandRepository } from '../common/command.repository';
import { checkedVersion } from '../common/version';
import { CatalogEventsRepository } from './catalog-events.repository';
import { DeliveryMethodModel } from './delivery-method.model';
import { CreateDeliveryMethodDto } from './dto/create-delivery-method.dto';
import { UpdateDeliveryMethodDto } from './dto/update-delivery-method.dto';

@Injectable()
export class DeliveryMethodService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly commands: CommandRepository,
    private readonly events: CatalogEventsRepository,
    private readonly pagination: CursorPagination,
  ) {}

  list(input: CursorQueryDto) {
    return this.pagination.read(
      this.source.getRepository(DeliveryMethodModel).createQueryBuilder('method'),
      input,
      {
        scope: 'fulfillment.deliveryMethod.list.v2',
        filters: {},
        order: [{ expression: 'method.code', direction: 'ASC', type: 'text' }],
      },
    );
  }

  async get(code: string): Promise<DeliveryMethodModel> {
    const method = await this.source.getRepository(DeliveryMethodModel).findOneBy({ code });
    if (!method) throw new NotFoundException('Delivery method not found');
    return method;
  }

  create(input: CreateDeliveryMethodDto): Promise<DeliveryMethodModel> {
    return this.commands.execute('delivery_method.create', input.commandId, input, async (manager) => {
      const method = manager.create(DeliveryMethodModel, {
        code: randomUUID(),
        name: input.name,
        enabled: input.enabled,
        version: '1',
      });
      await manager.save(method);
      await this.events.methodChanged(manager, method, input.actorUuid);
      return method;
    });
  }

  update(input: UpdateDeliveryMethodDto): Promise<DeliveryMethodModel> {
    checkedVersion(input.expectedVersion);

    return this.commands.execute('delivery_method.update', input.commandId, input, async (manager) => {
      const method = await manager.findOne(DeliveryMethodModel, {
        where: { code: input.code },
        lock: { mode: 'pessimistic_write' },
      });

      if (!method) {
        throw new NotFoundException('Delivery method not found');
      }

      if (method.version !== input.expectedVersion) {
        throw new ConflictException('Delivery method version conflict');
      }

      method.name = input.name;
      method.enabled = input.enabled;
      method.version = String(BigInt(method.version) + 1n);

      await manager.save(method);
      await this.events.methodChanged(manager, method, input.actorUuid);

      return method;
    });
  }
}
