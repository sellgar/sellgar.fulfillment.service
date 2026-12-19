import { BadRequestException } from '@nestjs/common';

const maximumVersion = 9223372036854775807n;

export function checkedVersion(value: unknown): string {
  if (typeof value === 'number' && (!Number.isSafeInteger(value) || value < 1)) {
    throw new BadRequestException('Invalid source version');
  }

  if ((typeof value !== 'number' && typeof value !== 'string') || !/^[1-9]\d*$/.test(String(value))) {
    throw new BadRequestException('Invalid source version');
  }

  const version = BigInt(value);

  if (version > maximumVersion) {
    throw new BadRequestException('Source version exceeds supported range');
  }

  return String(version);
}
