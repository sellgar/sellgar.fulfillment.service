import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { CommandRepository } from '../common/command.repository';
import { checkedVersion } from '../common/version';
import { CatalogEventsRepository } from './catalog-events.repository';
import { DeliveryMethodModel } from './delivery-method.model';
import { UpdateDeliveryMethodDto } from './dto/update-delivery-method.dto';

@Injectable()
export class DeliveryMethodService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly commands: CommandRepository,
    private readonly events: CatalogEventsRepository,
  ) {}

  list(): Promise<DeliveryMethodModel[]> {
    return this.source.getRepository(DeliveryMethodModel).find({ order: { code: 'ASC' } });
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
