import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OutboxModule } from '@sellgar/outbox';
import { PaginationModule } from '@sellgar/pagination';

import { CatalogController } from './catalog/catalog.controller';
import { CatalogEventsRepository } from './catalog/catalog-events.repository';
import { CarrierService } from './catalog/carrier.service';
import { CarrierPickupPointController } from './catalog/carrier-pickup-point.controller';
import { CarrierPickupPointService } from './catalog/carrier-pickup-point.service';
import { DeliveryMethodService } from './catalog/delivery-method.service';
import { PickupPointController } from './catalog/pickup-point.controller';
import { PickupPointService } from './catalog/pickup-point.service';
import { ReceivingOptionsController } from './catalog/receiving-options.controller';
import { ReceivingOptionsQuery } from './catalog/receiving-options.query';
import { ShopSettingsController } from './catalog/shop-settings.controller';
import { ShopSettingsService } from './catalog/shop-settings.service';
import { CommandRepository } from './common/command.repository';
import { FulfillmentDatabaseOptions } from './database/fulfillment-database.options';
import { HealthController } from './health/health.controller';
import { ShopEventsController } from './integration/shop/shop-events.controller';
import { ShopProjectionRepository } from './integration/shop/shop-projection.repository';
import { ShopRecoveryService } from './integration/shop/shop-recovery.service';
import { SHOP_SOURCE_CLIENT, ShopSourceGateway } from './integration/shop/shop-source.gateway';

export const FULFILLMENT_EVENT_CLIENT = 'FULFILLMENT_EVENT_CLIENT';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TypeOrmModule.forRootAsync({ useFactory: () => FulfillmentDatabaseOptions.create(process.env) }),
    PaginationModule,
    ClientsModule.registerAsync({
      isGlobal: true,
      clients: [
        { name: SHOP_SOURCE_CLIENT, queue: 'AMQP_SHOP_SRV_COMMAND_QUEUE' },
        { name: FULFILLMENT_EVENT_CLIENT, queue: null },
      ].map((client) => ({
        name: client.name,
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.RMQ,
          options: {
            urls: [
              {
                hostname: config.getOrThrow('AMQP_HOSTNAME'),
                port: Number(config.get('AMQP_PORT', 5672)),
                username: config.getOrThrow('AMQP_USERNAME'),
                password: config.getOrThrow('AMQP_PASSWORD'),
              },
            ],
            queue: client.queue ? config.getOrThrow<string>(client.queue) : '',
            queueOptions: client.queue ? { durable: true } : { durable: false, autoDelete: true },
            persistent: true,
            ...(client.queue
              ? {}
              : {
                  exchange: config.getOrThrow('AMQP_EVENTS_EXCHANGE'),
                  exchangeType: 'topic',
                  wildcards: true,
                }),
          },
        }),
      })),
    }),
    OutboxModule.forRoot({
      producer: 'fulfillment_srv',
      eventClientToken: FULFILLMENT_EVENT_CLIENT,
    }),
  ],
  controllers: [
    HealthController,
    CatalogController,
    ShopEventsController,
    PickupPointController,
    CarrierPickupPointController,
    ShopSettingsController,
    ReceivingOptionsController,
  ],
  providers: [
    CommandRepository,
    CatalogEventsRepository,
    CarrierService,
    DeliveryMethodService,
    PickupPointService,
    CarrierPickupPointService,
    ShopSettingsService,
    ReceivingOptionsQuery,
    ShopProjectionRepository,
    ShopSourceGateway,
    ShopRecoveryService,
  ],
})
export class AppModule {}
