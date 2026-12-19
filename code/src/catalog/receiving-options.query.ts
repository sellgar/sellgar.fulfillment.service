import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination } from '@sellgar/pagination';
import { DataSource } from 'typeorm';

import { ShopProjectionModel } from '../integration/shop/shop-projection.model';

import { CarrierPointsQueryDto } from './dto/carrier-points-query.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { CarrierPickupPointModel } from './carrier-pickup-point.model';
import { PickupPointModel } from './pickup-point.model';
import { ShopDeliveryOptionModel } from './shop-delivery-option.model';

@Injectable()
export class ReceivingOptionsQuery {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly pagination: CursorPagination,
  ) {}

  async options(shopUuid: string) {
    await this.assertShop(shopUuid);

    const options = await this.source
      .getRepository(ShopDeliveryOptionModel)
      .createQueryBuilder('option')
      .innerJoin('option.method', 'method')
      .where('option.shopUuid=:shopUuid AND option.enabled=true AND method.enabled=true', { shopUuid })
      .andWhere(
        `(
        (option.methodCode='pickup' AND EXISTS (
          SELECT 1 FROM pickup_point p JOIN shop_address_projection a
            ON a.uuid=p.address_uuid AND a.shop_uuid=p.shop_uuid
          WHERE p.shop_uuid=option.shop_uuid AND p.enabled=true AND a.present=true AND a.type='pickup'
        )) OR
        (option.methodCode='shipping' AND EXISTS (
          SELECT 1 FROM shop_carrier sc JOIN carrier c ON c.uuid=sc.carrier_uuid
          WHERE sc.shop_uuid=option.shop_uuid AND sc.enabled=true AND c.enabled=true
            AND EXISTS(SELECT 1 FROM carrier_pickup_point p WHERE p.carrier_uuid=c.uuid AND p.enabled=true)
        ))
      )`,
      )
      .orderBy('option.sortOrder', 'ASC')
      .addOrderBy('option.uuid', 'ASC')
      .getMany();

    return options.map((option) => ({
      uuid: option.uuid,
      version: option.version,
      methodCode: option.methodCode,
      name: option.name,
      costType: 'free' as const,
    }));
  }

  async pickupPoints(input: ShopQueryDto) {
    await this.assertShop(input.shopUuid);

    const query = this.source
      .getRepository(PickupPointModel)
      .createQueryBuilder('point')
      .innerJoinAndSelect('point.address', 'address')
      .where('point.shopUuid=:shopUuid AND point.enabled=true', { shopUuid: input.shopUuid })
      .andWhere("address.present=true AND address.type='pickup'")
      .andWhere(`EXISTS(SELECT 1 FROM shop_delivery_option o JOIN delivery_method m ON m.code=o.method_code
        WHERE o.shop_uuid=point.shop_uuid AND o.method_code='pickup' AND o.enabled=true AND m.enabled=true)`);

    const page = await this.pagination.read(query, input, {
      scope: 'fulfillment.pickupPoint.available',
      filters: { shopUuid: input.shopUuid },
      order: [{ expression: 'point.uuid', direction: 'ASC', type: 'uuid' }],
    });

    return {
      ...page,
      items: page.items.map((point) => ({
        uuid: point.uuid,
        version: point.version,
        name: point.name,
        address: point.address.address,
        addressVersion: point.address.sourceVersion,
        instructions: point.instructions,
      })),
    };
  }

  async carrierPickupPoints(input: CarrierPointsQueryDto) {
    const query = this.source
      .getRepository(CarrierPickupPointModel)
      .createQueryBuilder('point')
      .where('point.carrierUuid=:carrierUuid AND point.enabled=true', { carrierUuid: input.carrierUuid });

    const page = await this.pagination.read(query, input, {
      scope: 'fulfillment.carrierPickupPoint.available',
      filters: { carrierUuid: input.carrierUuid },
      order: [{ expression: 'point.uuid', direction: 'ASC', type: 'uuid' }],
    });

    return {
      ...page,
      items: page.items.map((point) => ({
        uuid: point.uuid,
        version: point.version,
        code: point.code,
        name: point.name,
        address: point.address,
        instructions: point.instructions,
      })),
    };
  }

  private async assertShop(uuid: string): Promise<void> {
    if (!(await this.source.getRepository(ShopProjectionModel).existsBy({ uuid }))) {
      throw new ServiceUnavailableException('Shop projection is not ready');
    }
  }
}
