import { BadRequestException } from '@nestjs/common';
import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

export async function checkedEntity<T extends object>(type: ClassConstructor<T>, input: unknown): Promise<T> {
  const entity = plainToInstance(type, input);

  if (!entity || (await validate(entity, { whitelist: true, forbidUnknownValues: true })).length > 0) {
    throw new BadRequestException('Invalid integration data');
  }

  return entity;
}
