import { describe, expect, it, beforeAll } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.DB_USER = 'x';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'x';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);

let app: import('express').Express;
beforeAll(async () => {
  app = (await import('../src/app.js')).createApp();
});

// These tests need no database: they cover paths rejected before any DB access.
describe('auth guards & validation (no DB)', () => {
  it('rejects protected route without token', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });
  it('rejects invalid bearer token', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', 'Bearer nope');
    expect(res.status).toBe(401);
  });
  it('validates login body', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('refresh without cookie is 401', async () => {
    const res = await request(app).post('/api/auth/refresh');
    expect(res.status).toBe(401);
  });
  it('unknown route is 404 JSON', async () => {
    const res = await request(app).get('/api/nothing');
    expect(res.status).toBe(404);
  });
});

