import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { ShopQueryDto } from './dto/shop-query.dto';
import { ReceivingOptionsQuery } from './receiving-options.query';

@Controller()
export class ReceivingOptionsController {
  constructor(private readonly receiving: ReceivingOptionsQuery) {}

  @MessagePattern({ cmd: 'fulfillment.receivingOptions.get' })
  options(@Payload() input: ShopQueryDto) {
    return this.receiving.options(input);
  }

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.available' })
  pickupPoints(@Payload() input: ShopQueryDto) {
    return this.receiving.pickupPoints(input);
  }
}
