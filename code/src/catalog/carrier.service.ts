import { randomUUID } from 'node:crypto';

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination, CursorQueryDto } from '@sellgar/pagination';
import { DataSource, QueryFailedError } from 'typeorm';

import { CommandRepository } from '../common/command.repository';
import { checkedVersion } from '../common/version';
import { CarrierModel } from './carrier.model';
import { CatalogEventsRepository } from './catalog-events.repository';
import { CreateCarrierDto } from './dto/create-carrier.dto';
import { UpdateCarrierDto } from './dto/update-carrier.dto';

@Injectable()
export class CarrierService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly commands: CommandRepository,
    private readonly events: CatalogEventsRepository,
    private readonly pagination: CursorPagination,
  ) {}

  async get(uuid: string): Promise<CarrierModel> {
    const entity = await this.source.getRepository(CarrierModel).findOneBy({ uuid });
    if (!entity) throw new NotFoundException('Carrier not found');
    return entity;
  }

  list(input: CursorQueryDto) {
    const query = this.source.getRepository(CarrierModel).createQueryBuilder('carrier');

    return this.pagination.read(query, input, {
      scope: 'fulfillment.carrier.list',
      filters: {},
      order: [{ expression: 'carrier.uuid', direction: 'ASC', type: 'uuid' }],
    });
  }

  async create(input: CreateCarrierDto): Promise<CarrierModel> {
    try {
      return await this.commands.execute('carrier.create', input.commandId, input, async (manager) => {
        const carrier = manager.create(CarrierModel, {
          uuid: randomUUID(),
          code: input.code,
          name: input.name,
          enabled: input.enabled,
          version: '1',
        });

        await manager.save(carrier);
        await this.events.changed(manager, 'carrier', carrier, input.actorUuid);

        return carrier;
      });
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Carrier code already exists');
      }

      throw error;
    }
  }

  update(input: UpdateCarrierDto): Promise<CarrierModel> {
    checkedVersion(input.expectedVersion);

    return this.commands.execute('carrier.update', input.commandId, input, async (manager) => {
      const carrier = await manager.findOne(CarrierModel, {
        where: { uuid: input.uuid },
        lock: { mode: 'pessimistic_write' },
      });

      if (!carrier) {
        throw new NotFoundException('Carrier not found');
      }

      if (carrier.version !== input.expectedVersion) {
        throw new ConflictException('Carrier version conflict');
      }

      carrier.name = input.name;
      carrier.enabled = input.enabled;
      carrier.version = String(BigInt(carrier.version) + 1n);

      await manager.save(carrier);
      await this.events.changed(manager, 'carrier', carrier, input.actorUuid);

      return carrier;
    });
  }
}
