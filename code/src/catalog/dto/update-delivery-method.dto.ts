import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

import { CreateDeliveryMethodDto } from './create-delivery-method.dto';

export class UpdateDeliveryMethodDto extends CreateDeliveryMethodDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  code: string;

  @IsString()
  @Matches(/^[1-9]\d*$/)
  expectedVersion: string;
}
