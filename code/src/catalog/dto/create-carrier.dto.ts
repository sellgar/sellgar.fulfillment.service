import { Transform } from 'class-transformer';
import { IsBoolean, IsString, Matches, MaxLength, MinLength } from 'class-validator';

import { CommandDto } from './command.dto';

export class CreateCarrierDto extends CommandDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,63}$/)
  code: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  name: string;

  @IsBoolean()
  enabled: boolean;
}
