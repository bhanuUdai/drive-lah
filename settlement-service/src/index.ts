import app from './app';
import { config } from './config';
import { logger } from './utils/logger';
import { pool } from './db/pool';

async function main() {
  try {
    await pool.query('SELECT 1');
    logger.info('Database connection established');
  } catch (error) {
    logger.error({ error }, 'Failed to connect to database');
    process.exit(1);
  }

  app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.nodeEnv }, 'Settlement service started');
  });
}

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  await pool.end();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  await pool.end();
  process.exit(0);
});

main();
