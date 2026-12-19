import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';

import { CommandDto } from './command.dto';

export class UpdateDeliveryMethodDto extends CommandDto {
  @IsIn(['pickup', 'shipping'])
  code: 'pickup' | 'shipping';

  @IsString()
  @Matches(/^[1-9]\d*$/)
  expectedVersion: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  name: string;

  @IsBoolean()
  enabled: boolean;
}
