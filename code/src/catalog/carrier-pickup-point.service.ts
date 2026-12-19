import { randomUUID } from 'node:crypto';

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination } from '@sellgar/pagination';
import { DataSource, QueryFailedError } from 'typeorm';

import { CommandRepository } from '../common/command.repository';
import { checkedVersion } from '../common/version';
import { CarrierModel } from './carrier.model';
import { CarrierPickupPointModel } from './carrier-pickup-point.model';
import { CatalogEventsRepository } from './catalog-events.repository';
import { CarrierPointsQueryDto } from './dto/carrier-points-query.dto';
import { CreateCarrierPickupPointDto } from './dto/create-carrier-pickup-point.dto';
import { UpdateCarrierPickupPointDto } from './dto/update-carrier-pickup-point.dto';

@Injectable()
export class CarrierPickupPointService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly commands: CommandRepository,
    private readonly events: CatalogEventsRepository,
    private readonly pagination: CursorPagination,
  ) {}

  async get(uuid: string, carrierUuid: string): Promise<CarrierPickupPointModel> {
    const entity = await this.source.getRepository(CarrierPickupPointModel).findOneBy({ uuid, carrierUuid });
    if (!entity) throw new NotFoundException('CarrierPickupPoint not found');
    return entity;
  }

  list(input: CarrierPointsQueryDto) {
    const query = this.source
      .getRepository(CarrierPickupPointModel)
      .createQueryBuilder('point')
      .where('point.carrierUuid=:carrierUuid', { carrierUuid: input.carrierUuid });

    return this.pagination.read(query, input, {
      scope: 'fulfillment.carrierPickupPoint.list',
      filters: { carrierUuid: input.carrierUuid },
      order: [{ expression: 'point.uuid', direction: 'ASC', type: 'uuid' }],
    });
  }

  async create(input: CreateCarrierPickupPointDto): Promise<CarrierPickupPointModel> {
    try {
      return await this.commands.execute(
        'carrier_pickup_point.create',
        input.commandId,
        input,
        async (manager) => {
          const carrier = await manager.findOneBy(CarrierModel, { uuid: input.carrierUuid });

          if (!carrier) {
            throw new NotFoundException('Carrier not found');
          }

          const point = manager.create(CarrierPickupPointModel, {
            uuid: randomUUID(),
            carrierUuid: input.carrierUuid,
            code: input.code,
            name: input.name,
            address: input.address,
            instructions: input.instructions ?? null,
            enabled: input.enabled,
            version: '1',
          });

          await manager.save(point);
          await this.events.changed(manager, 'carrier_pickup_point', point, input.actorUuid);

          return point;
        },
      );
    } catch (error) {
      throw this.writeError(error);
    }
  }

  async update(input: UpdateCarrierPickupPointDto): Promise<CarrierPickupPointModel> {
    checkedVersion(input.expectedVersion);

    try {
      return await this.commands.execute(
        'carrier_pickup_point.update',
        input.commandId,
        input,
        async (manager) => {
          const point = await manager.findOne(CarrierPickupPointModel, {
            where: { uuid: input.uuid, carrierUuid: input.carrierUuid },
            lock: { mode: 'pessimistic_write' },
          });

          if (!point) {
            throw new NotFoundException('Carrier pickup point not found');
          }

          if (point.version !== input.expectedVersion) {
            throw new ConflictException('Carrier pickup point version conflict');
          }

          point.code = input.code;
          point.name = input.name;
          point.address = input.address;
          point.instructions = input.instructions ?? null;
          point.enabled = input.enabled;
          point.version = String(BigInt(point.version) + 1n);

          await manager.save(point);
          await this.events.changed(manager, 'carrier_pickup_point', point, input.actorUuid);

          return point;
        },
      );
    } catch (error) {
      throw this.writeError(error);
    }
  }

  private writeError(error: unknown): unknown {
    if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
      return new ConflictException('Pickup point code already exists for this carrier');
    }

    return error;
  }
}
