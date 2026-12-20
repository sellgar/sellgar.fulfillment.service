import { IsEnum } from 'class-validator';
import { DeliveryMethodCode } from '../delivery-method-code.enum';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, IsUUID, Matches } from 'class-validator';

import { CommandDto } from './command.dto';

export class SetShopDeliveryOptionDto extends CommandDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;

  @IsEnum(DeliveryMethodCode)
  methodCode: DeliveryMethodCode;

  @IsString()
  @Matches(/^(0|[1-9]\d*)$/)
  expectedVersion: string;

  @IsBoolean()
  enabled: boolean;
}
