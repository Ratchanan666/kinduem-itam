import knex, { Knex } from 'knex';
import type { ConnectionOptions } from 'mysql2';
import path from 'path';
import { env } from '../config/env';

export const knexConfig: Knex.Config = {
  client: 'mysql2',
  connection: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    // MySQL 8 (caching_sha2_password): needed for the first login after the server (re)starts on a non-TLS connection.
    allowPublicKeyRetrieval: env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
  } as ConnectionOptions as Knex.StaticConnectionConfig,
  pool: {
    min: 0,
    max: 10,
    // Keep every session in UTC so NOW()/CURRENT_TIMESTAMP match the UTC values written by the API,
    // whatever time zone the MySQL server uses.
    afterCreate: (conn: any, done: (err: Error | null, conn: unknown) => void) => {
      conn.query("SET time_zone = '+00:00'", (err: Error | null) => done(err, conn));
    },
  },
  migrations: {
    directory: path.join(__dirname, 'migrations'),
    loadExtensions: ['.ts', '.js'],
  },
  seeds: {
    directory: path.join(__dirname, 'seeds'),
    loadExtensions: ['.ts', '.js'],
  },
};

export const db = knex(knexConfig);

