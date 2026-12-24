import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Database } from './db/database';
import { Worker } from './events/worker';

async function bootstrap() {
  if(process.env.WORKER_ONLY==='1') {
    const worker=await NestFactory.createApplicationContext(AppModule);
    worker.enableShutdownHooks();
    await worker.get(Database).migrate();
    worker.get(Worker).start();
    return;
  }
  const app=await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.get(Database).migrate();
  await app.listen(Number(process.env.PORT ?? 3000),'0.0.0.0');
}
void bootstrap().catch((e:unknown)=>{console.error(e);process.exitCode=1;});
