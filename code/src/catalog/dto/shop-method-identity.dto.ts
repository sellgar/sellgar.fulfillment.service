import { IsEnum } from 'class-validator';
import { DeliveryMethodCode } from '../delivery-method-code.enum';
import { Transform } from 'class-transformer';
import { IsString, IsUUID } from 'class-validator';

export class ShopMethodIdentityDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;

  @IsEnum(DeliveryMethodCode)
  methodCode: DeliveryMethodCode;
}
