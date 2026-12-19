import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import { CommandDto } from './command.dto';

export class SetShopDeliveryOptionDto extends CommandDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;

  @IsIn(['pickup', 'shipping'])
  methodCode: 'pickup' | 'shipping';

  @IsString()
  @Matches(/^(0|[1-9]\d*)$/)
  expectedVersion: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  name: string;

  @IsBoolean()
  enabled: boolean;

  @IsInt()
  @Min(0)
  @Max(2147483647)
  sortOrder: number;
}
