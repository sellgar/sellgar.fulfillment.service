import { HttpException, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { DataSource } from 'typeorm';

import { ShopProjectionRepository } from './shop-projection.repository';
import { ShopSourceGateway } from './shop-source.gateway';

@Injectable()
export class ShopRecoveryService implements OnModuleDestroy {
  private readonly logger = new Logger(ShopRecoveryService.name);
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private stopped = false;
  private bootstrapped = false;

  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly gateway: ShopSourceGateway,
    private readonly projections: ShopProjectionRepository,
    private readonly config: ConfigService,
  ) {}

  start(): void {
    if (this.timer || this.stopped) {
      return;
    }

    this.bootstrapped = String(this.config.get('FULFILLMENT_BOOTSTRAP_ON_START', 'true')) !== 'true';
    this.timer = setInterval(
      () => this.tick(),
      Number(this.config.get('FULFILLMENT_RECOVERY_INTERVAL_MS', 5000)),
    );
    this.tick();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;

    if (this.timer) {
      clearInterval(this.timer);
    }

    await this.pending;
  }

  async synchronize(uuid: string): Promise<void> {
    const snapshot = await this.gateway.get(uuid);

    if (this.snapshotUuid(snapshot) !== uuid.toLowerCase()) {
      throw new Error('Shop recovery returned another shop');
    }

    await this.projections.synchronize(snapshot);
  }

  async bootstrap(): Promise<boolean> {
    const seen = new Set<string>();
    let nextToken: string | undefined;
    let complete = true;

    while (!this.stopped) {
      const page = await this.gateway.list(nextToken);
      const token = page?.meta?.nextToken;

      if (
        !Array.isArray(page?.items) ||
        (token !== null && (typeof token !== 'string' || token.length === 0 || seen.has(token)))
      ) {
        throw new Error('Invalid shop bootstrap page');
      }

      for (const shop of page.items) {
        if (this.stopped) {
          return false;
        }

        try {
          await this.projections.synchronize(shop);
        } catch (error) {
          complete = false;
          this.logFailure('bootstrap_shop', error, this.snapshotUuid(shop));
        }
      }

      if (token === null) {
        return complete;
      }

      seen.add(token);
      nextToken = token;
    }

    return false;
  }

  private tick(): void {
    if (this.pending || this.stopped) {
      return;
    }

    this.pending = this.recover()
      .catch((error) => this.logFailure('cycle', error))
      .finally(() => {
        this.pending = undefined;
      });
  }

  private async recover(): Promise<void> {
    const issues: { aggregate_uuid: string }[] = await this.source.query(`
      SELECT ie.aggregate_uuid FROM sync_issue si JOIN inbox_event ie USING(event_uuid)
      WHERE si.resolved_at IS NULL AND ie.producer='shop_srv' AND ie.aggregate_type='shop'
      GROUP BY ie.aggregate_uuid
      ORDER BY MIN(COALESCE(si.last_attempt_at, '-infinity'::timestamptz)),
        MIN(si.created_at), ie.aggregate_uuid LIMIT 50`);

    for (const issue of issues) {
      if (this.stopped) {
        return;
      }

      try {
        await this.source.query(
          `UPDATE sync_issue si SET last_attempt_at=now() FROM inbox_event ie
          WHERE ie.event_uuid=si.event_uuid AND ie.producer='shop_srv' AND ie.aggregate_type='shop'
            AND ie.aggregate_uuid=$1 AND si.resolved_at IS NULL`,
          [issue.aggregate_uuid],
        );
        await this.synchronize(issue.aggregate_uuid);
      } catch (error) {
        this.logFailure('shop', error, issue.aggregate_uuid);
      }
    }

    if (!this.stopped && !this.bootstrapped) {
      try {
        this.bootstrapped = await this.bootstrap();
      } catch (error) {
        this.logFailure('bootstrap', error);
      }
    }
  }

  private snapshotUuid(input: unknown): string | undefined {
    const uuid = input && typeof input === 'object' ? (input as { uuid?: unknown }).uuid : undefined;

    return typeof uuid === 'string' && isUUID(uuid) ? uuid.toLowerCase() : undefined;
  }

  private logFailure(phase: string, error: unknown, shopUuid?: string): void {
    const cause = error instanceof Error && error.cause ? error.cause : error;
    const statusCode =
      cause instanceof HttpException
        ? cause.getStatus()
        : cause && typeof cause === 'object' && 'statusCode' in cause
          ? cause.statusCode
          : undefined;

    this.logger.warn({
      message: 'Shop projection recovery will retry',
      phase,
      ...(shopUuid ? { shopUuid } : {}),
      errorType: cause instanceof Error ? cause.name : 'UpstreamError',
      ...(typeof statusCode === 'number' ? { statusCode } : {}),
    });
  }
}
