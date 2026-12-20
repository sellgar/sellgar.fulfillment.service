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
import { CatalogEventsRepository } from './catalog-events.repository';
import { DeliveryMethodCode } from './delivery-method-code.enum';
import { DeliveryMethodModel } from './delivery-method.model';
import { PickupPointModel } from './pickup-point.model';
import { SaveShopSettingsDto, ShopMethodChangeDto, ShopPointChangeDto } from './dto/save-shop-settings.dto';
import { SetShopDeliveryOptionDto } from './dto/set-shop-delivery-option.dto';
import { SetShopPickupPointDto } from './dto/set-shop-pickup-point.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { ShopDeliveryOptionModel } from './shop-delivery-option.model';
import { ShopPickupPointModel } from './shop-pickup-point.model';

@Injectable()
export class ShopSettingsService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly commands: CommandRepository,
    private readonly events: CatalogEventsRepository,
    private readonly pagination: CursorPagination,
  ) {}

  async methodSettings(input: ShopQueryDto) {
    await this.assertShop(input.shopUuid);
    const page = await this.pagination.read(
      this.source.getRepository(DeliveryMethodModel).createQueryBuilder('method'),
      input,
      {
        scope: 'fulfillment.shop.methodSettings',
        filters: { shopUuid: input.shopUuid },
        order: [{ expression: 'method.code', direction: 'ASC', type: 'text' }],
      },
    );
    const settings = page.items.length
      ? await this.source.getRepository(ShopDeliveryOptionModel).findBy({
          shopUuid: input.shopUuid,
          methodCode: In(page.items.map((method) => method.code)),
        })
      : [];
    const byMethod = new Map(settings.map((setting) => [setting.methodCode, setting]));
    return {
      items: page.items.map((method) => ({ method, setting: byMethod.get(method.code) ?? null })),
      meta: page.meta,
    };
  }

  async methodSetting(shopUuid: string, methodCode: DeliveryMethodCode) {
    await this.assertShop(shopUuid);
    const method = await this.source.getRepository(DeliveryMethodModel).findOneBy({ code: methodCode });
    if (!method) throw new NotFoundException('Delivery method not found');
    const setting = await this.source
      .getRepository(ShopDeliveryOptionModel)
      .findOneBy({ shopUuid, methodCode });
    return { method, setting };
  }

  async pickupPointSettings(input: ShopQueryDto) {
    await this.assertShop(input.shopUuid);
    const page = await this.pagination.read(
      this.source.getRepository(PickupPointModel).createQueryBuilder('point'),
      input,
      {
        scope: 'fulfillment.shop.pickupPointSettings',
        filters: { shopUuid: input.shopUuid },
        order: [{ expression: 'point.uuid', direction: 'ASC', type: 'uuid' }],
      },
    );
    const settings = page.items.length
      ? await this.source.getRepository(ShopPickupPointModel).findBy({
          shopUuid: input.shopUuid,
          pickupPointUuid: In(page.items.map((point) => point.uuid)),
        })
      : [];
    const byPoint = new Map(settings.map((setting) => [setting.pickupPointUuid, setting]));
    return {
      items: page.items.map((point) => ({ point, setting: byPoint.get(point.uuid) ?? null })),
      meta: page.meta,
    };
  }

  async pickupPointSetting(shopUuid: string, pickupPointUuid: string) {
    await this.assertShop(shopUuid);
    const point = await this.source.getRepository(PickupPointModel).findOneBy({ uuid: pickupPointUuid });
    if (!point) throw new NotFoundException('Pickup point not found');
    const setting = await this.source
      .getRepository(ShopPickupPointModel)
      .findOneBy({ shopUuid, pickupPointUuid });
    return { point, setting };
  }

  save(input: SaveShopSettingsDto) {
    for (const change of [...input.methods, ...input.pickupPoints]) {
      if (change.expectedVersion !== '0') checkedVersion(change.expectedVersion);
    }
    return this.commands.execute('shop_settings.save', input.commandId, input, async (manager) => {
      await this.lockShop(manager, input.shopUuid);
      const methods: ShopDeliveryOptionModel[] = [];
      const pickupPoints: ShopPickupPointModel[] = [];
      for (const change of input.methods) {
        methods.push(await this.applyMethod(manager, input.shopUuid, change, input.actorUuid));
      }
      for (const change of input.pickupPoints) {
        pickupPoints.push(await this.applyPoint(manager, input.shopUuid, change, input.actorUuid));
      }
      return { shopUuid: input.shopUuid, methods, pickupPoints };
    });
  }

  setOption(input: SetShopDeliveryOptionDto): Promise<ShopDeliveryOptionModel> {
    if (input.expectedVersion !== '0') checkedVersion(input.expectedVersion);
    return this.commands.execute('shop_delivery_option.set.v2', input.commandId, input, async (manager) => {
      await this.lockShop(manager, input.shopUuid);
      return this.applyMethod(manager, input.shopUuid, input, input.actorUuid);
    });
  }

  setPickupPoint(input: SetShopPickupPointDto): Promise<ShopPickupPointModel> {
    if (input.expectedVersion !== '0') checkedVersion(input.expectedVersion);
    return this.commands.execute('shop_pickup_point.set', input.commandId, input, async (manager) => {
      await this.lockShop(manager, input.shopUuid);
      return this.applyPoint(manager, input.shopUuid, input, input.actorUuid);
    });
  }

  async summaries(shopUuids: string[]) {
    if (!shopUuids.length) return [];
    const [shops, methods, points] = await Promise.all([
      this.source.query('SELECT uuid FROM shop_projection WHERE uuid=ANY($1::uuid[])', [shopUuids]),
      this.source.query(
        `SELECT o.shop_uuid, count(*)::int AS count,
        (array_agg(m.name ORDER BY m.name, m.code))[1:3] AS names
        FROM shop_delivery_option o JOIN delivery_method m ON m.code=o.method_code
        WHERE o.shop_uuid=ANY($1::uuid[]) AND o.enabled GROUP BY o.shop_uuid`,
        [shopUuids],
      ),
      this.source.query(
        `SELECT s.shop_uuid, count(*)::int AS count,
        (array_agg(p.name ORDER BY p.name, p.uuid))[1:3] AS names
        FROM shop_pickup_point s JOIN pickup_point p ON p.uuid=s.pickup_point_uuid
        WHERE s.shop_uuid=ANY($1::uuid[]) AND s.enabled GROUP BY s.shop_uuid`,
        [shopUuids],
      ),
    ]);
    const ready = new Set(shops.map((row: { uuid: string }) => row.uuid));
    const byShop = (rows: { shop_uuid: string; count: number; names: string[] }[]) =>
      new Map(rows.map((row) => [row.shop_uuid, row]));
    const byMethod = byShop(methods),
      byPoint = byShop(points);
    return shopUuids.map((shopUuid) => ({
      shopUuid,
      ready: ready.has(shopUuid),
      methodCount: byMethod.get(shopUuid)?.count ?? 0,
      methodNames: byMethod.get(shopUuid)?.names ?? [],
      pointCount: byPoint.get(shopUuid)?.count ?? 0,
      pointNames: byPoint.get(shopUuid)?.names ?? [],
    }));
  }

  private async applyMethod(
    manager: EntityManager,
    shopUuid: string,
    input: ShopMethodChangeDto,
    actorUuid: string,
  ) {
    if (!(await manager.existsBy(DeliveryMethodModel, { code: input.methodCode })))
      throw new NotFoundException('Delivery method not found');
    const current = await manager.findOneBy(ShopDeliveryOptionModel, {
      shopUuid,
      methodCode: input.methodCode,
    });
    if ((current?.version ?? '0') !== input.expectedVersion)
      throw new ConflictException('Shop delivery option version conflict');
    const option =
      current ??
      manager.create(ShopDeliveryOptionModel, {
        uuid: randomUUID(),
        shopUuid,
        methodCode: input.methodCode,
        version: '0',
      });
    option.enabled = input.enabled;
    option.version = String(BigInt(option.version) + 1n);
    await manager.save(option);
    await this.events.changed(manager, 'shop_delivery_option', option, actorUuid);
    return option;
  }

  private async applyPoint(
    manager: EntityManager,
    shopUuid: string,
    input: ShopPointChangeDto,
    actorUuid: string,
  ) {
    if (!(await manager.existsBy(PickupPointModel, { uuid: input.pickupPointUuid })))
      throw new NotFoundException('Pickup point not found');
    const current = await manager.findOneBy(ShopPickupPointModel, {
      shopUuid,
      pickupPointUuid: input.pickupPointUuid,
    });
    if ((current?.version ?? '0') !== input.expectedVersion)
      throw new ConflictException('Shop pickup point version conflict');
    const setting =
      current ??
      manager.create(ShopPickupPointModel, {
        uuid: randomUUID(),
        shopUuid,
        pickupPointUuid: input.pickupPointUuid,
        version: '0',
      });
    setting.enabled = input.enabled;
    setting.version = String(BigInt(setting.version) + 1n);
    await manager.save(setting);
    await this.events.changed(manager, 'shop_pickup_point', setting, actorUuid);
    return setting;
  }

  private async assertShop(uuid: string): Promise<void> {
    if (!(await this.source.getRepository(ShopProjectionModel).existsBy({ uuid })))
      throw new ServiceUnavailableException('Shop projection is not ready');
  }

  private async lockShop(manager: EntityManager, uuid: string): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `fulfillment-shop:${uuid}`,
    ]);
    if (!(await manager.existsBy(ShopProjectionModel, { uuid })))
      throw new ServiceUnavailableException('Shop projection is not ready');
  }
}
