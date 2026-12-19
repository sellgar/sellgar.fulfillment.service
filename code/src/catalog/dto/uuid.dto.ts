import { Transform } from 'class-transformer';
import { IsUUID } from 'class-validator';

export class UuidDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  uuid: string;
}
