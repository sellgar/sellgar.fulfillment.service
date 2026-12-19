import { Controller, HttpException, Logger } from '@nestjs/common';
import { Ctx, EventPattern, Payload, RmqContext } from '@nestjs/microservices';

import { ShopProjectionRepository } from './shop-projection.repository';

@Controller()
export class ShopEventsController {
  private readonly logger = new Logger(ShopEventsController.name);

  constructor(private readonly projections: ShopProjectionRepository) {}

  @EventPattern(['shop.created', 'shop.updated'])
  async apply(@Payload() input: unknown, @Ctx() context: RmqContext): Promise<void> {
    const channel = context.getChannelRef();
    const message = context.getMessage();

    try {
      await this.projections.apply(input);
      channel.ack(message);
    } catch (error) {
      const permanent = error instanceof HttpException && [400, 409].includes(error.getStatus());

      if (permanent) {
        this.logger.error('Rejected shop event; inspect the dead-letter queue');
      } else {
        this.logger.warn('Shop event was not persisted; retrying after a delay');
        await new Promise<void>((resolve) => setTimeout(resolve, 1000));
      }

      channel.nack(message, false, !permanent);
    }
  }
}
