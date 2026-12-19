import { join } from 'node:path';

import { DataSourceOptions } from 'typeorm';

import { CarrierModel } from '../catalog/carrier.model';
import { CarrierPickupPointModel } from '../catalog/carrier-pickup-point.model';
import { DeliveryMethodModel } from '../catalog/delivery-method.model';
import { PickupPointModel } from '../catalog/pickup-point.model';
import { ShopCarrierModel } from '../catalog/shop-carrier.model';
import { ShopDeliveryOptionModel } from '../catalog/shop-delivery-option.model';
import { ShopAddressProjectionModel } from '../integration/shop/shop-address-projection.model';
import { ShopProjectionModel } from '../integration/shop/shop-projection.model';

export class FulfillmentDatabaseOptions {
  static create(env: NodeJS.ProcessEnv): DataSourceOptions {
    const schema = env.FULFILLMENT_DATABASE_SCHEMA ?? 'public';

    if (!/^[a-z_][a-z0-9_]*$/.test(schema)) {
      throw new Error('Invalid FULFILLMENT_DATABASE_SCHEMA');
    }

    for (const name of [
      'DATABASE_HOST',
      'DATABASE_USERNAME',
      'DATABASE_PASSWORD',
      'DATABASE_DATABASE_NAME',
    ]) {
      if (!env[name]) {
        throw new Error(`Missing configuration: ${name}`);
      }
    }

    return {
      type: 'postgres',
      host: env.DATABASE_HOST,
      port: Number(env.DATABASE_PORT ?? 5432),
      username: env.DATABASE_USERNAME,
      password: env.DATABASE_PASSWORD,
      database: env.DATABASE_DATABASE_NAME,
      schema,
      extra: { options: `-c search_path=${schema},public` },
      entities: [
        CarrierModel,
        CarrierPickupPointModel,
        DeliveryMethodModel,
        PickupPointModel,
        ShopCarrierModel,
        ShopDeliveryOptionModel,
        ShopProjectionModel,
        ShopAddressProjectionModel,
      ],
      migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
      installExtensions: false,
      synchronize: false,
      migrationsRun: false,
      dropSchema: false,
    };
  }
}
