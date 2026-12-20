import { Transform } from 'class-transformer';
import { IsUUID } from 'class-validator';

export class ShopPickupPointIdentityDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  pickupPointUuid: string;
}
