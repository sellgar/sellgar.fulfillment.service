import { Transform } from 'class-transformer';
import { IsBoolean, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

import { CommandDto } from './command.dto';

export class SetShopDeliveryOptionDto extends CommandDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  methodCode: string;

  @IsString()
  @Matches(/^(0|[1-9]\d*)$/)
  expectedVersion: string;

  @IsBoolean()
  enabled: boolean;
}
