import { Transform } from 'class-transformer';
import { IsBoolean, IsString, MaxLength, MinLength } from 'class-validator';

import { CommandDto } from './command.dto';

export class CreateDeliveryMethodDto extends CommandDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  name: string;

  @IsBoolean()
  enabled: boolean;
}
