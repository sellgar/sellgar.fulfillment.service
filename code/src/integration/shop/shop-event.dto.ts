import { Transform, Type } from 'class-transformer';
import { Equals, IsIn, IsString, IsUUID, ValidateNested } from 'class-validator';

import { checkedVersion } from '../../common/version';
import { ShopSnapshotDto } from './shop-snapshot.dto';

export class ShopEventDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  eventUuid: string;

  @Equals('shop_srv')
  producer: 'shop_srv';

  @Equals('shop')
  aggregateType: 'shop';

  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  aggregateId: string;

  @Transform(({ value }) => checkedVersion(value))
  @IsString()
  aggregateVersion: string;

  @IsIn(['shop.created', 'shop.updated'])
  eventType: 'shop.created' | 'shop.updated';

  @Equals(3)
  schemaVersion: 3;

  @Type(() => ShopSnapshotDto)
  @ValidateNested()
  payload: ShopSnapshotDto;
}
