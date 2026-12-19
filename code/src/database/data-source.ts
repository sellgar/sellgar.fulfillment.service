import { existsSync } from 'node:fs';

import { DataSource } from 'typeorm';

import { FulfillmentDatabaseOptions } from './fulfillment-database.options';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default new DataSource(FulfillmentDatabaseOptions.create(process.env));
