import { Injectable } from '@nestjs/common';
import { OutboxWriter } from '@sellgar/outbox';
import { EntityManager } from 'typeorm';

@Injectable()
export class CatalogEventsRepository {
  constructor(private readonly writer: OutboxWriter) {}

  changed(
    manager: EntityManager,
    aggregateType:
      'carrier' | 'pickup_point' | 'carrier_pickup_point' | 'shop_delivery_option' | 'shop_carrier',
    entity: { uuid: string; version: string },
    actorUuid: string,
  ): Promise<void> {
    return this.writer.add(manager, {
      eventType: `fulfillment.${aggregateType}.updated.v1`,
      aggregateType,
      aggregateId: entity.uuid,
      aggregateVersion: entity.version,
      payload: { ...entity, actorUuid },
    });
  }

  methodChanged(
    manager: EntityManager,
    method: { code: string; version: string },
    actorUuid: string,
  ): Promise<void> {
    return this.writer.add(manager, {
      eventType: 'fulfillment.delivery_method.updated.v1',
      aggregateType: 'delivery_method',
      aggregateId: method.code,
      aggregateVersion: method.version,
      payload: { ...method, actorUuid },
    });
  }
}
