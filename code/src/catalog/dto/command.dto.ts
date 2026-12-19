import { Transform } from 'class-transformer';
import { IsUUID } from 'class-validator';

export class CommandDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  commandId: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  actorUuid: string;
}
