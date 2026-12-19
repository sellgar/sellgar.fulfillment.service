import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { CarrierPointsQueryDto } from './dto/carrier-points-query.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { ReceivingOptionsQuery } from './receiving-options.query';

@Controller()
export class ReceivingOptionsController {
  constructor(private readonly receiving: ReceivingOptionsQuery) {}

  @MessagePattern({ cmd: 'fulfillment.receivingOptions.get' })
  options(@Payload() input: ShopQueryDto) {
    return this.receiving.options(input.shopUuid);
  }

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.available' })
  pickupPoints(@Payload() input: ShopQueryDto) {
    return this.receiving.pickupPoints(input);
  }

  @MessagePattern({ cmd: 'fulfillment.carrierPickupPoint.available' })
  carrierPickupPoints(@Payload() input: CarrierPointsQueryDto) {
    return this.receiving.carrierPickupPoints(input);
  }
}
