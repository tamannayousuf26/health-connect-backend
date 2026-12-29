import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import app from '../src/app.js';
import { prisma } from '../src/db.js';
import { auth, makeUser, PASSWORD, resetDb } from './helpers.js';

beforeEach(resetDb);

const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });

it('needs a token for protected routes', async () => {
  await request(app).get('/api/appointments/mine').expect(401);
  await request(app).get('/api/appointments/mine').set('Authorization', 'Bearer fake').expect(401);
});

it('returns a token only for the right password', async () => {
  await makeUser('sara');
  await login('sara@test.dev', 'wrong').expect(401);
  await login('nobody@test.dev', PASSWORD).expect(401);

  const { body } = await login('sara@test.dev', PASSWORD).expect(200);
  expect(body.token).toBeTruthy();
  expect(body.user).not.toHaveProperty('passwordHash');
});

it('always registers a patient, even if someone asks for admin', async () => {
  const body = { name: 'Hacker', email: 'h@test.dev', password: PASSWORD, role: 'admin' };
  await request(app).post('/api/auth/register').send(body).expect(201);
  expect((await prisma.user.findUnique({ where: { email: body.email } })).role).toBe('patient');
  await request(app).post('/api/auth/register').send(body).expect(409);
});

it('keeps patients out of staff routes', async () => {
  const patient = await makeUser('sara');
  await request(app).get('/api/appointments').set(auth(patient)).expect(403);
  await request(app).get('/api/admin/stats').set(auth(patient)).expect(403);
});
