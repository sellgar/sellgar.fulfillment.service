import { Transform } from 'class-transformer';
import { IsUUID } from 'class-validator';

import { UuidDto } from './uuid.dto';

export class ShopPointIdentityDto extends UuidDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;
}
