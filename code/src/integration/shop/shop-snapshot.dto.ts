import { Transform, Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';

import { checkedVersion } from '../../common/version';
import { ShopAddressSnapshotDto } from './shop-address-snapshot.dto';

export class ShopSnapshotDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  uuid: string;

  @Transform(({ value }) => checkedVersion(value))
  @IsString()
  version: string;

  @IsString()
  @MaxLength(1024)
  name: string;

  @IsArray()
  @ArrayUnique((item: ShopAddressSnapshotDto) => item.uuid)
  @ValidateNested({ each: true })
  @Type(() => ShopAddressSnapshotDto)
  addresses: ShopAddressSnapshotDto[];
}
