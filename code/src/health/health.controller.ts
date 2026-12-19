import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

@Controller('health')
export class HealthController {
  private readonly connected = new Set<string>();

  constructor(@InjectDataSource() private readonly source: DataSource) {}

  setConsumerConnected(name: string, connected: boolean): void {
    if (connected) {
      this.connected.add(name);
    } else {
      this.connected.delete(name);
    }
  }

  @Get()
  async get() {
    if (!this.connected.has('commands') || !this.connected.has('events')) {
      throw new ServiceUnavailableException('Fulfillment consumers are unavailable');
    }

    await this.source.query('SELECT 1 FROM shop_projection LIMIT 1');

    return { service: 'fulfillment_srv', status: 'ok' };
  }
}
