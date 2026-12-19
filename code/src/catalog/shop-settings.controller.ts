import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { SetShopCarrierDto } from './dto/set-shop-carrier.dto';
import { SetShopDeliveryOptionDto } from './dto/set-shop-delivery-option.dto';
import { ShopCarrierIdentityDto } from './dto/shop-carrier-identity.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { ShopSettingsService } from './shop-settings.service';

@Controller()
export class ShopSettingsController {
  constructor(private readonly settings: ShopSettingsService) {}

  @MessagePattern({ cmd: 'fulfillment.shop.options' })
  options(@Payload() input: ShopQueryDto) {
    return this.settings.options(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.carriers' })
  carriers(@Payload() input: ShopQueryDto) {
    return this.settings.carriers(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.carrierSettings' })
  carrierSettings(@Payload() input: ShopQueryDto) {
    return this.settings.carrierSettings(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.carrierSetting' })
  carrierSetting(@Payload() input: ShopCarrierIdentityDto) {
    return this.settings.carrierSetting(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.setOption' })
  setOption(@Payload() input: SetShopDeliveryOptionDto) {
    return this.settings.setOption(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.setCarrier' })
  setCarrier(@Payload() input: SetShopCarrierDto) {
    return this.settings.setCarrier(input);
  }
}
