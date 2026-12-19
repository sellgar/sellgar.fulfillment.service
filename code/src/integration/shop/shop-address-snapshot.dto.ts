import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class ShopAddressSnapshotDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  uuid: string;

  @IsIn(['claims', 'returns', 'pickup'])
  type: 'claims' | 'returns' | 'pickup';

  @IsString()
  @MaxLength(4096)
  address: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  comment: string | null = null;
}
