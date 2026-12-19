import { Transform } from 'class-transformer';
import { IsUUID } from 'class-validator';

export class ShopCarrierIdentityDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  carrierUuid: string;
}
