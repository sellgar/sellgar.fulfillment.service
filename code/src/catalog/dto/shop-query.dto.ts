import { Transform } from 'class-transformer';
import { IsUUID } from 'class-validator';
import { CursorQueryDto } from '@sellgar/pagination';

export class ShopQueryDto extends CursorQueryDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  shopUuid: string;
}
