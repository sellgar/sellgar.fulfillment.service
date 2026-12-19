import { Transform } from 'class-transformer';
import { IsString, IsUUID, Matches } from 'class-validator';

import { CreatePickupPointDto } from './create-pickup-point.dto';

export class UpdatePickupPointDto extends CreatePickupPointDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  uuid: string;

  @IsString()
  @Matches(/^[1-9]\d*$/)
  expectedVersion: string;
}
