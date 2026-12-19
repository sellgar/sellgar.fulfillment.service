import { createHash } from 'node:crypto';

import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

@Injectable()
export class CommandRepository {
  constructor(@InjectDataSource() private readonly source: DataSource) {}

  execute<T extends object>(
    type: string,
    commandId: string,
    input: object,
    effect: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const request = JSON.stringify({ type, input }, (_key, value: unknown) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      const record = value as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    });
    const hash = createHash('sha256').update(request).digest('hex');

    return this.source.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `fulfillment-command:${commandId}`,
      ]);

      const [receipt] = await manager.query(
        'SELECT command_type, request_hash, result FROM command_request WHERE command_id=$1',
        [commandId],
      );

      if (receipt) {
        if (receipt.command_type !== type || receipt.request_hash !== hash) {
          throw new ConflictException('Command ID belongs to another request');
        }

        return receipt.result as T;
      }

      const result = await effect(manager);

      await manager.query(
        'INSERT INTO command_request(command_id, command_type, request_hash, result) VALUES ($1,$2,$3,$4)',
        [commandId, type, hash, JSON.stringify(result)],
      );

      return result;
    });
  }
}
