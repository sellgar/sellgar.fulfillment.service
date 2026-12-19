import { BadGatewayException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

export const SHOP_SOURCE_CLIENT = 'FULFILLMENT_SHOP_SOURCE';

export interface ShopSourcePage {
  items: unknown[];
  meta: { nextToken: string | null };
}

@Injectable()
export class ShopSourceGateway {
  constructor(
    @Inject(SHOP_SOURCE_CLIENT) private readonly client: ClientProxy,
    private readonly config: ConfigService,
  ) {}

  get(uuid: string): Promise<unknown> {
    return this.request('shop.getByUuid', { uuid });
  }

  list(nextToken?: string): Promise<ShopSourcePage> {
    return this.request('shop.getAll', { limit: 100, ...(nextToken ? { nextToken } : {}) });
  }

  private async request<T>(cmd: string, data: object): Promise<T> {
    try {
      return await firstValueFrom(
        this.client
          .send<T>({ cmd }, data)
          .pipe(timeout(Number(this.config.get('SOURCE_REQUEST_TIMEOUT_MS', 5000)))),
      );
    } catch (cause) {
      throw new BadGatewayException('Shop source is unavailable', { cause });
    }
  }
}
