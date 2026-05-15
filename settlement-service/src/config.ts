export interface Config {
  port: number;
  nodeEnv: string;

  db: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    maxConnections: number;
  };

  gateway: {
    baseUrl: string;
    timeoutMs: number;
    maxRetries: number;
    initialDelayMs: number;
  };

  logging: {
    level: string;
  };
}

export function loadConfig(): Config {
  return {
    port: parseInt(process.env.PORT || '3000', 10),
    nodeEnv: process.env.NODE_ENV || 'development',

    db: {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      database: process.env.DB_NAME || 'settlement',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || 'postgres',
      maxConnections: parseInt(process.env.DB_MAX_CONNECTIONS || '10', 10),
    },

    gateway: {
      baseUrl: process.env.GATEWAY_URL || 'http://localhost:3001',
      timeoutMs: parseInt(process.env.GATEWAY_TIMEOUT_MS || '3000', 10),
      maxRetries: parseInt(process.env.GATEWAY_MAX_RETRIES || '3', 10),
      initialDelayMs: parseInt(process.env.GATEWAY_INITIAL_DELAY_MS || '200', 10),
    },

    logging: {
      level: process.env.LOG_LEVEL || 'info',
    },
  };
}

export const config = loadConfig();
