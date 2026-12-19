import { Transform } from 'class-transformer';
import { IsString, IsUUID, Matches } from 'class-validator';

import { CreateCarrierPickupPointDto } from './create-carrier-pickup-point.dto';

export class UpdateCarrierPickupPointDto extends CreateCarrierPickupPointDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  uuid: string;

  @IsString()
  @Matches(/^[1-9]\d*$/)
  expectedVersion: string;
}
