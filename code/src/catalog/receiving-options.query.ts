import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination } from '@sellgar/pagination';
import { DataSource } from 'typeorm';

import { ShopProjectionModel } from '../integration/shop/shop-projection.model';
import { ShopQueryDto } from './dto/shop-query.dto';
import { DeliveryMethodCode } from './delivery-method-code.enum';
import { ShopDeliveryOptionModel } from './shop-delivery-option.model';
import { ShopPickupPointModel } from './shop-pickup-point.model';

@Injectable()
export class ReceivingOptionsQuery {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly pagination: CursorPagination,
  ) {}

  async options(input: ShopQueryDto) {
    await this.assertShop(input.shopUuid);
    const query = this.source
      .getRepository(ShopDeliveryOptionModel)
      .createQueryBuilder('setting')
      .innerJoinAndSelect('setting.method', 'method')
      .where('setting.shopUuid=:shopUuid AND setting.enabled=true', {
        shopUuid: input.shopUuid,
      });
    const page = await this.pagination.read(query, input, {
      scope: 'fulfillment.receivingOptions.available.v2',
      filters: { shopUuid: input.shopUuid },
      order: [{ expression: 'setting.uuid', direction: 'ASC', type: 'uuid' }],
    });
    return {
      ...page,
      items: page.items.map((setting) => ({
        uuid: setting.uuid,
        version: setting.version,
        methodCode: setting.methodCode,
        name: setting.method.name,
        costType: 'free' as const,
      })),
    };
  }

  async pickupPoints(input: ShopQueryDto) {
    await this.assertShop(input.shopUuid);
    const query = this.source
      .getRepository(ShopPickupPointModel)
      .createQueryBuilder('setting')
      .innerJoinAndSelect('setting.point', 'point')
      .where('setting.shopUuid=:shopUuid AND setting.enabled=true AND point.enabled=true', {
        shopUuid: input.shopUuid,
      })
      .andWhere(
        `EXISTS (SELECT 1 FROM shop_delivery_option method_setting
        WHERE method_setting.shop_uuid=setting.shop_uuid AND method_setting.method_code=:pickup
          AND method_setting.enabled=true)`,
        { pickup: DeliveryMethodCode.Pickup },
      );
    const page = await this.pagination.read(query, input, {
      scope: 'fulfillment.pickupPoint.available.v3',
      filters: { shopUuid: input.shopUuid },
      order: [{ expression: 'setting.uuid', direction: 'ASC', type: 'uuid' }],
    });
    return {
      ...page,
      items: page.items.map((setting) => ({
        uuid: setting.point.uuid,
        version: setting.point.version,
        name: setting.point.name,
        address: setting.point.address,
        instructions: setting.point.instructions,
        settingUuid: setting.uuid,
        settingVersion: setting.version,
      })),
    };
  }

  private async assertShop(uuid: string): Promise<void> {
    if (!(await this.source.getRepository(ShopProjectionModel).existsBy({ uuid })))
      throw new ServiceUnavailableException('Shop projection is not ready');
  }
}
