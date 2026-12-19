import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { CursorQueryDto } from '@sellgar/pagination';

import { CarrierService } from './carrier.service';
import { DeliveryMethodService } from './delivery-method.service';
import { CreateCarrierDto } from './dto/create-carrier.dto';
import { UpdateCarrierDto } from './dto/update-carrier.dto';
import { UpdateDeliveryMethodDto } from './dto/update-delivery-method.dto';
import { UuidDto } from './dto/uuid.dto';

@Controller()
export class CatalogController {
  constructor(
    private readonly carriers: CarrierService,
    private readonly methods: DeliveryMethodService,
  ) {}

  @MessagePattern({ cmd: 'fulfillment.carrier.get' })
  get(@Payload() input: UuidDto) {
    return this.carriers.get(input.uuid);
  }

  @MessagePattern({ cmd: 'fulfillment.carrier.list' })
  carriersList(@Payload() input: CursorQueryDto) {
    return this.carriers.list(input);
  }

  @MessagePattern({ cmd: 'fulfillment.carrier.create' })
  createCarrier(@Payload() input: CreateCarrierDto) {
    return this.carriers.create(input);
  }

  @MessagePattern({ cmd: 'fulfillment.carrier.update' })
  updateCarrier(@Payload() input: UpdateCarrierDto) {
    return this.carriers.update(input);
  }

  @MessagePattern({ cmd: 'fulfillment.deliveryMethod.list' })
  methodsList() {
    return this.methods.list();
  }

  @MessagePattern({ cmd: 'fulfillment.deliveryMethod.update' })
  updateMethod(@Payload() input: UpdateDeliveryMethodDto) {
    return this.methods.update(input);
  }
}
