import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closeDatabasePool, getDatabasePool } from '../src/db/client.js';

const app = createApp();
// Queries are replaced below; this suite never connects to a real database.
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/vantage_test';
process.env.CLIENT_URL = 'http://localhost:5173';
after(closeDatabasePool);

test('malformed auth JSON returns a safe JSON 400 instead of an HTML stack trace', async () => {
  const response = await request(app).post('/api/auth/login')
    .set('Content-Type', 'application/json').send('{"password":');
  assert.equal(response.status, 400);
  assert.match(response.headers['content-type'], /application\/json/);
  assert.equal(response.body.error, 'Invalid JSON body');
  assert.equal(response.text.includes('SyntaxError'), false);
});

test('database failure during login returns safe JSON without internal details', async (t) => {
  t.mock.method(getDatabasePool(), 'query', async () => {
    throw new Error('private-database-host-and-credentials');
  });
  const response = await request(app).post('/api/auth/login')
    .set('Origin', 'http://localhost:5173')
    .send({ email: 'audit@example.com', password: 'valid-password' });
  assert.equal(response.status, 500);
  assert.match(response.headers['content-type'], /application\/json/);
  assert.deepEqual(response.body, { error: 'Internal server error' });
  assert.equal(response.text.includes('private-database'), false);
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('oversized auth body returns JSON 413 without echoing its contents', async () => {
  const response = await request(app).post('/api/auth/register')
    .send({ password: 'x'.repeat(110_000) });
  assert.equal(response.status, 413);
  assert.deepEqual(response.body, { error: 'Request body too large' });
});

test('unsupported JSON charset remains a safe JSON 415 client error', async () => {
  const response = await request(app).post('/api/auth/login')
    .set('Content-Type', 'application/json; charset=iso-8859-1').send('{}');
  assert.equal(response.status, 415);
  assert.deepEqual(response.body, { error: 'Unsupported request encoding' });
});

test('unsupported content encoding remains a safe JSON 415 client error', async () => {
  const response = await request(app).post('/api/auth/login')
    .set('Content-Type', 'application/json').set('Content-Encoding', 'unsupported').send('{}');
  assert.equal(response.status, 415);
  assert.deepEqual(response.body, { error: 'Unsupported request encoding' });
});
