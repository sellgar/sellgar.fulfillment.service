import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { CarrierPickupPointService } from './carrier-pickup-point.service';
import { CarrierPointsQueryDto } from './dto/carrier-points-query.dto';
import { CreateCarrierPickupPointDto } from './dto/create-carrier-pickup-point.dto';
import { UpdateCarrierPickupPointDto } from './dto/update-carrier-pickup-point.dto';
import { CarrierPointIdentityDto } from './dto/carrier-point-identity.dto';

@Controller()
export class CarrierPickupPointController {
  constructor(private readonly points: CarrierPickupPointService) {}

  @MessagePattern({ cmd: 'fulfillment.carrierPickupPoint.get' })
  get(@Payload() input: CarrierPointIdentityDto) {
    return this.points.get(input.uuid, input.carrierUuid);
  }

  @MessagePattern({ cmd: 'fulfillment.carrierPickupPoint.list' })
  list(@Payload() input: CarrierPointsQueryDto) {
    return this.points.list(input);
  }

  @MessagePattern({ cmd: 'fulfillment.carrierPickupPoint.create' })
  create(@Payload() input: CreateCarrierPickupPointDto) {
    return this.points.create(input);
  }

  @MessagePattern({ cmd: 'fulfillment.carrierPickupPoint.update' })
  update(@Payload() input: UpdateCarrierPickupPointDto) {
    return this.points.update(input);
  }
}
