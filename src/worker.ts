import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

/**
 * Queue worker process: runs every BullMQ processor (QueueWorkersModule) and
 * no HTTP server. Started by dist/src/start.js in production, or on its own with
 * `pnpm run start:worker` (built) / `pnpm run start:worker:dev` (watch).
 */
async function bootstrap() {
  // Process env wins over .env in ConfigModule, so this always enables the
  // processors here, whatever .env says.
  process.env.QUEUE_WORKERS_ENABLED = 'true';

  const app = await NestFactory.createApplicationContext(AppModule);
  // Lets BullMQ finish the active job and close cleanly on SIGTERM / SIGINT.
  app.enableShutdownHooks();

  const logger = new Logger('QueueWorker');
  logger.log(`Queue worker started (pid ${process.pid})`);

  // Started by the supervisor: exit if it goes away so no orphan keeps running old code.
  if (process.send) {
    process.on('disconnect', () => {
      logger.warn('Supervisor disconnected; shutting down');
      void app.close().finally(() => process.exit(0));
    });
  }
}

void bootstrap();
