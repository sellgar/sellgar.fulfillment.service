import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { SaveShopSettingsDto } from './dto/save-shop-settings.dto';
import { ShopSummariesDto } from './dto/shop-summaries.dto';
import { SetShopDeliveryOptionDto } from './dto/set-shop-delivery-option.dto';
import { SetShopPickupPointDto } from './dto/set-shop-pickup-point.dto';
import { ShopMethodIdentityDto } from './dto/shop-method-identity.dto';
import { ShopPickupPointIdentityDto } from './dto/shop-pickup-point-identity.dto';
import { ShopQueryDto } from './dto/shop-query.dto';
import { ShopSettingsService } from './shop-settings.service';

@Controller()
export class ShopSettingsController {
  constructor(private readonly settings: ShopSettingsService) {}

  @MessagePattern({ cmd: 'fulfillment.shop.saveSettings' })
  save(@Payload() input: SaveShopSettingsDto) {
    return this.settings.save(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.summaries' })
  summaries(@Payload() input: ShopSummariesDto) {
    return this.settings.summaries(input.shopUuids);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.methodSettings' })
  methodSettings(@Payload() input: ShopQueryDto) {
    return this.settings.methodSettings(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.methodSetting' })
  methodSetting(@Payload() input: ShopMethodIdentityDto) {
    return this.settings.methodSetting(input.shopUuid, input.methodCode);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.setOption' })
  setOption(@Payload() input: SetShopDeliveryOptionDto) {
    return this.settings.setOption(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.pickupPointSettings' })
  pickupPointSettings(@Payload() input: ShopQueryDto) {
    return this.settings.pickupPointSettings(input);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.pickupPointSetting' })
  pickupPointSetting(@Payload() input: ShopPickupPointIdentityDto) {
    return this.settings.pickupPointSetting(input.shopUuid, input.pickupPointUuid);
  }

  @MessagePattern({ cmd: 'fulfillment.shop.setPickupPoint' })
  setPickupPoint(@Payload() input: SetShopPickupPointDto) {
    return this.settings.setPickupPoint(input);
  }
}
