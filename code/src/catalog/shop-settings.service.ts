import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { CursorPagination } from '@sellgar/pagination';
import { DataSource, EntityManager, In } from 'typeorm';

import { CommandRepository } from '../common/command.repository';
import { checkedVersion } from '../common/version';
import { ShopProjectionModel } from '../integration/shop/shop-projection.model';
import { CarrierModel } from './carrier.model';
import { CatalogEventsRepository } from './catalog-events.repository';
import { SetShopCarrierDto } from './dto/set-shop-carrier.dto';
import { SetShopDeliveryOptionDto } from './dto/set-shop-delivery-option.dto';
import { ShopCarrierIdentityDto } from './dto/shop-carrier-identity.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { ShopCarrierSetting } from './read-model/shop-carrier-setting';
import { ShopCarrierModel } from './shop-carrier.model';
import { ShopDeliveryOptionModel } from './shop-delivery-option.model';

@Injectable()
export class ShopSettingsService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly commands: CommandRepository,
    private readonly events: CatalogEventsRepository,
    private readonly pagination: CursorPagination,
  ) {}

  options(input: ShopQueryDto): Promise<ShopDeliveryOptionModel[]> {
    return this.source.getRepository(ShopDeliveryOptionModel).find({
      where: { shopUuid: input.shopUuid },
      order: { sortOrder: 'ASC', uuid: 'ASC' },
    });
  }

  carriers(input: ShopQueryDto) {
    const query = this.source
      .getRepository(ShopCarrierModel)
      .createQueryBuilder('assignment')
      .innerJoinAndSelect('assignment.carrier', 'carrier')
      .where('assignment.shopUuid=:shopUuid', { shopUuid: input.shopUuid });

    return this.pagination.read(query, input, {
      scope: 'fulfillment.shop.carriers',
      filters: { shopUuid: input.shopUuid },
      order: [{ expression: 'assignment.uuid', direction: 'ASC', type: 'uuid' }],
    });
  }

  async carrierSettings(input: ShopQueryDto) {
    await this.assertShop(input.shopUuid);
    const page = await this.pagination.read(
      this.source.getRepository(CarrierModel).createQueryBuilder('carrier'),
      input,
      {
        scope: 'fulfillment.shop.carrierSettings',
        filters: { shopUuid: input.shopUuid },
        order: [{ expression: 'carrier.uuid', direction: 'ASC', type: 'uuid' }],
      },
    );
    const settings = page.items.length
      ? await this.source.getRepository(ShopCarrierModel).findBy({
          shopUuid: input.shopUuid,
          carrierUuid: In(page.items.map((carrier) => carrier.uuid)),
        })
      : [];
    const byCarrier = new Map(settings.map((setting) => [setting.carrierUuid, setting]));
    const items: ShopCarrierSetting[] = page.items.map((carrier) => ({
      carrier,
      setting: byCarrier.get(carrier.uuid) ?? null,
    }));
    return { items, meta: page.meta };
  }

  async carrierSetting(input: ShopCarrierIdentityDto): Promise<ShopCarrierSetting> {
    await this.assertShop(input.shopUuid);
    const carrier = await this.source.getRepository(CarrierModel).findOneBy({ uuid: input.carrierUuid });
    if (!carrier) throw new NotFoundException('Carrier not found');
    const setting = await this.source.getRepository(ShopCarrierModel).findOneBy({
      shopUuid: input.shopUuid,
      carrierUuid: input.carrierUuid,
    });
    return { carrier, setting };
  }

  setOption(input: SetShopDeliveryOptionDto): Promise<ShopDeliveryOptionModel> {
    if (input.expectedVersion !== '0') {
      checkedVersion(input.expectedVersion);
    }

    return this.commands.execute('shop_delivery_option.set', input.commandId, input, async (manager) => {
      await this.lockShop(manager, input.shopUuid);

      const current = await manager.findOneBy(ShopDeliveryOptionModel, {
        shopUuid: input.shopUuid,
        methodCode: input.methodCode,
      });

      if ((current?.version ?? '0') !== input.expectedVersion) {
        throw new ConflictException('Shop delivery option version conflict');
      }

      const option =
        current ??
        manager.create(ShopDeliveryOptionModel, {
          uuid: randomUUID(),
          shopUuid: input.shopUuid,
          methodCode: input.methodCode,
          version: '0',
        });

      option.name = input.name;
      option.enabled = input.enabled;
      option.sortOrder = input.sortOrder;
      option.version = String(BigInt(option.version) + 1n);

      await manager.save(option);
      await this.events.changed(manager, 'shop_delivery_option', option, input.actorUuid);

      return option;
    });
  }

  setCarrier(input: SetShopCarrierDto): Promise<ShopCarrierModel> {
    if (input.expectedVersion !== '0') {
      checkedVersion(input.expectedVersion);
    }

    return this.commands.execute('shop_carrier.set', input.commandId, input, async (manager) => {
      await this.lockShop(manager, input.shopUuid);

      if (!(await manager.existsBy(CarrierModel, { uuid: input.carrierUuid }))) {
        throw new NotFoundException('Carrier not found');
      }

      const current = await manager.findOneBy(ShopCarrierModel, {
        shopUuid: input.shopUuid,
        carrierUuid: input.carrierUuid,
      });

      if ((current?.version ?? '0') !== input.expectedVersion) {
        throw new ConflictException('Shop carrier version conflict');
      }

      const assignment =
        current ??
        manager.create(ShopCarrierModel, {
          uuid: randomUUID(),
          shopUuid: input.shopUuid,
          carrierUuid: input.carrierUuid,
          version: '0',
        });

      assignment.enabled = input.enabled;
      assignment.version = String(BigInt(assignment.version) + 1n);

      await manager.save(assignment);
      await this.events.changed(manager, 'shop_carrier', assignment, input.actorUuid);

      return assignment;
    });
  }

  private async assertShop(uuid: string): Promise<void> {
    if (!(await this.source.getRepository(ShopProjectionModel).existsBy({ uuid })))
      throw new ServiceUnavailableException('Shop projection is not ready');
  }

  private async lockShop(manager: EntityManager, uuid: string): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `fulfillment-shop:${uuid}`,
    ]);

    if (!(await manager.existsBy(ShopProjectionModel, { uuid }))) {
      throw new ServiceUnavailableException('Shop projection is not ready');
    }
  }
}
