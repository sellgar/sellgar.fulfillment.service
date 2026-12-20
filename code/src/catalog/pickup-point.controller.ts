import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { CursorQueryDto } from '@sellgar/pagination';

import { CreatePickupPointDto } from './dto/create-pickup-point.dto';
import { UpdatePickupPointDto } from './dto/update-pickup-point.dto';
import { PickupPointService } from './pickup-point.service';
import { UuidDto } from './dto/uuid.dto';

@Controller()
export class PickupPointController {
  constructor(private readonly points: PickupPointService) {}

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.get' })
  get(@Payload() input: UuidDto) {
    return this.points.get(input.uuid);
  }

  @MessagePattern({ cmd: 'fulfillment.pickupPoint.list' })
  list(@Payload() input: CursorQueryDto) {
    return this.points.list(input);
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
