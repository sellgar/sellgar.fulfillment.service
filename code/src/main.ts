import 'reflect-metadata';

import { ConfigService } from '@nestjs/config';

import { createFulfillmentApplication } from './bootstrap';

async function main(): Promise<void> {
  const app = await createFulfillmentApplication();

  await app.listen(Number(app.get(ConfigService).get('PORT', 8080)));
}

void main();
