import { Transform } from 'class-transformer';
import { IsBoolean, IsString, IsUUID, Matches } from 'class-validator';

import { CommandDto } from './command.dto';

export class SetShopPickupPointDto extends CommandDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  pickupPointUuid: string;

  @IsString()
  @Matches(/^(0|[1-9]\d*)$/)
  expectedVersion: string;

  @IsBoolean()
  enabled: boolean;
}
