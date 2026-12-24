import { Module } from '@nestjs/common';
import { Accounts } from './accounts/accounts';
import { Api } from './api.controller';
import { Catalog } from './catalog/catalog';
import { Database } from './db/database';
import { Operations } from './events/operations';
import { Worker } from './events/worker';
import { HealthModule } from './health/health.module';
import { Payments } from './payments/payments';

@Module({imports:[HealthModule],controllers:[Api],providers:[Database,Accounts,Catalog,Operations,Payments,Worker]})
export class AppModule {}
