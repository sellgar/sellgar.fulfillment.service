import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { CursorQueryDto } from '@sellgar/pagination';

import { DeliveryMethodService } from './delivery-method.service';
import { CreateDeliveryMethodDto } from './dto/create-delivery-method.dto';
import { MethodIdentityDto } from './dto/method-identity.dto';
import { UpdateDeliveryMethodDto } from './dto/update-delivery-method.dto';

@Controller()
export class CatalogController {
  constructor(private readonly methods: DeliveryMethodService) {}

  @MessagePattern({ cmd: 'fulfillment.deliveryMethod.list' })
  methodsList(@Payload() input: CursorQueryDto) {
    return this.methods.list(input);
  }

  @MessagePattern({ cmd: 'fulfillment.deliveryMethod.get' })
  get(@Payload() input: MethodIdentityDto) {
    return this.methods.get(input.code);
  }

  @MessagePattern({ cmd: 'fulfillment.deliveryMethod.create' })
  create(@Payload() input: CreateDeliveryMethodDto) {
    return this.methods.create(input);
  }

  @MessagePattern({ cmd: 'fulfillment.deliveryMethod.update' })
  update(@Payload() input: UpdateDeliveryMethodDto) {
    return this.methods.update(input);
  }
}
