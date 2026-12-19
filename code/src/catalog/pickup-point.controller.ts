import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { CreatePickupPointDto } from './dto/create-pickup-point.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { UpdatePickupPointDto } from './dto/update-pickup-point.dto';
import { PickupPointService } from './pickup-point.service';
import { ShopPointIdentityDto } from './dto/shop-point-identity.dto';

@Controller()
export class PickupPointController {
  constructor(private readonly points: PickupPointService) {}

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.get' })
  get(@Payload() input: ShopPointIdentityDto) {
    return this.points.get(input.uuid, input.shopUuid);
  }

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.list' })
  list(@Payload() input: ShopQueryDto) {
    return this.points.list(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.addresses' })
  addresses(@Payload() input: ShopQueryDto) {
    return this.points.addresses(input);
  }

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.create' })
  create(@Payload() input: CreatePickupPointDto) {
    return this.points.create(input);
  }

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.update' })
  update(@Payload() input: UpdatePickupPointDto) {
    return this.points.update(input);
  }
}
