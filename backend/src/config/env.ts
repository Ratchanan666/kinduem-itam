import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().default(3306),
  DB_USER: z.string(),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string(),
  // Safe on this machine / a private Docker network. For a remote DB leave it false and use TLS instead.
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z.enum(['true', 'false']).optional(),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(7),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'), // set true when served over HTTPS
  APP_TIMEZONE: z.string().default('Asia/Bangkok'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MAX_LOGIN_ATTEMPTS: z.coerce.number().default(5),
  LOCK_MINUTES: z.coerce.number().default(15),
  SEED_ADMIN_USERNAME: z.string().default('admin'),
  SEED_ADMIN_PASSWORD: z.string().min(8).optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const isLocalDb = ['127.0.0.1', 'localhost', '::1'].includes(parsed.data.DB_HOST);
export const env = {
  ...parsed.data,
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: parsed.data.DB_ALLOW_PUBLIC_KEY_RETRIEVAL
    ? parsed.data.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true'
    : isLocalDb,
};
