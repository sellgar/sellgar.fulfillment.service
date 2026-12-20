import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

import { CommandDto } from './command.dto';

export class ShopMethodChangeDto {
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

export class ShopPointChangeDto {
  @IsUUID()
  pickupPointUuid: string;

  @IsString()
  @Matches(/^(0|[1-9]\d*)$/)
  expectedVersion: string;

  @IsBoolean()
  enabled: boolean;
}

export class SaveShopSettingsDto extends CommandDto {
  @IsUUID()
  shopUuid: string;

  @IsArray()
  @ArrayMaxSize(1000)
  @ArrayUnique((item: ShopMethodChangeDto | null) => item?.methodCode)
  @ValidateNested({ each: true })
  @Type(() => ShopMethodChangeDto)
  methods: ShopMethodChangeDto[];

  @IsArray()
  @ArrayMaxSize(1000)
  @ArrayUnique((item: ShopPointChangeDto | null) => item?.pickupPointUuid)
  @ValidateNested({ each: true })
  @Type(() => ShopPointChangeDto)
  pickupPoints: ShopPointChangeDto[];
}
