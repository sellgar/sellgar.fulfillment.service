import { Transform } from 'class-transformer';
import { IsString, IsUUID, MaxLength } from 'class-validator';

import { checkedVersion } from '../../common/version';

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
}
