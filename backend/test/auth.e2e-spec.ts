import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const REGISTER_INPUT = {
  name: 'Test User',
  email: 'test@example.com',
};
const PASSWORD = 'password123';

describe('Auth API with PostgreSQL', () => {
  let app: INestApplication<Server> | undefined;
  let prisma: PrismaService;
  let server: Server;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = testingModule.createNestApplication<INestApplication<Server>>({
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await prisma.session.deleteMany();
    await prisma.emailCode.deleteMany();
    await prisma.user.deleteMany();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function getCsrf(): Promise<{ cookie: string; token: string }> {
    const res = await request(server).get('/auth/csrf');
    const cookie =
      (res.headers['set-cookie'] as string[] | undefined)?.find((c) =>
        c.startsWith('csrf_token='),
      ) ?? '';
    const token = (res.body as { csrfToken?: string }).csrfToken ?? '';

    return { cookie, token };
  }

  async function register(input = REGISTER_INPUT) {
    const { cookie, token } = await getCsrf();

    return request(server)
      .post('/auth/register')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send(input);
  }

  // Verifies email and sets password in one step (as the real flow works).
  async function verifyAndSetPassword(email = REGISTER_INPUT.email) {
    const code = await prisma.emailCode
      .findFirst({ where: { user: { email } } })
      .then(async (record) => {
        if (!record) {
          throw new Error(`No email code found for ${email}`);
        }
        // Decode digest back is not possible — reset with known code instead.
        const { codeDigest } =
          await import('../src/modules/auth/auth.crypto.js');
        const { ConfigService } = await import('@nestjs/config');
        const cfg = app?.get(ConfigService);
        const knownCode = '123456';
        await prisma.emailCode.update({
          where: { id: record.id },
          data: {
            digest: codeDigest(
              cfg?.get('AUTH_CODE_SECRET') as string,
              email,
              'VERIFY_EMAIL',
              knownCode,
            ),
          },
        });

        return knownCode;
      });

    const { cookie, token } = await getCsrf();

    return request(server)
      .post('/auth/verify-email')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({ email, code, password: PASSWORD });
  }

  async function login(email = REGISTER_INPUT.email, pass = PASSWORD) {
    const { cookie, token } = await getCsrf();

    return request(server)
      .post('/auth/login')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({ email, password: pass, rememberMe: false });
  }

  describe('GET /auth/settings', () => {
    it('возвращает emailEnabled', async () => {
      const res = await request(server).get('/auth/settings');
      expect(res.status).toBe(200);
      expect(typeof (res.body as { emailEnabled: unknown }).emailEnabled).toBe(
        'boolean',
      );
    });
  });

  describe('POST /auth/register', () => {
    it('создаёт аккаунт и возвращает 202', async () => {
      const res = await register();
      expect(res.status).toBe(202);
      expect(res.body).toHaveProperty('message');
    });

    it('возвращает 202 для существующего email (не раскрывает факт существования)', async () => {
      await register();
      const res = await register();
      expect(res.status).toBe(202);
    });

    it('возвращает 400 при невалидных данных', async () => {
      const { cookie, token } = await getCsrf();
      const res = await request(server)
        .post('/auth/register')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({ email: 'not-an-email' });
      expect(res.status).toBe(400);
    });
  });

  describe('POST /auth/verify-email', () => {
    it('подтверждает email, устанавливает пароль и возвращает сообщение', async () => {
      await register();
      const res = await verifyAndSetPassword();
      expect(res.status).toBe(200);
      expect((res.body as { message: unknown }).message).toBeTruthy();
      const cookies = (res.headers['set-cookie'] as string[] | undefined) ?? [];
      expect(cookies.some((c) => c.startsWith('access_token='))).toBe(false);
    });

    it('возвращает 400 при неверном коде', async () => {
      await register();
      const { cookie, token } = await getCsrf();
      const res = await request(server)
        .post('/auth/verify-email')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({
          email: REGISTER_INPUT.email,
          code: '000000',
          password: PASSWORD,
        });
      expect(res.status).toBe(400);
    });
  });

  describe('POST /auth/login', () => {
    beforeEach(async () => {
      await register();
      await verifyAndSetPassword();
    });

    it('выдаёт 401 при неверном пароле', async () => {
      const res = await login(REGISTER_INPUT.email, 'wrongpassword');
      expect(res.status).toBe(401);
    });

    it('выдаёт 401 для несуществующего email', async () => {
      const res = await login('nobody@example.com');
      expect(res.status).toBe(401);
    });

    it('возвращает данные пользователя при успешном входе', async () => {
      const res = await login();
      expect(res.status).toBe(200);
      expect((res.body as { user: unknown }).user).toMatchObject({
        email: REGISTER_INPUT.email,
        name: REGISTER_INPUT.name,
        emailVerified: true,
      });
      const cookies = res.headers['set-cookie'] as string[] | undefined;
      expect(cookies?.some((c) => c.startsWith('access_token='))).toBe(true);
    });
  });

  describe('GET /auth/me', () => {
    it('возвращает 401 без токена', async () => {
      const res = await request(server).get('/auth/me');
      expect(res.status).toBe(401);
    });

    it('возвращает данные текущего пользователя с валидным токеном', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const cookies = (
        loginRes.headers['set-cookie'] as unknown as string[]
      ).join('; ');

      const res = await request(server).get('/auth/me').set('Cookie', cookies);

      expect(res.status).toBe(200);
      expect((res.body as { user: { email: string } }).user.email).toBe(
        REGISTER_INPUT.email,
      );
    });
  });

  describe('POST /auth/logout', () => {
    it('выходит из аккаунта и инвалидирует сессию', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const cookies = (
        loginRes.headers['set-cookie'] as unknown as string[]
      ).join('; ');

      const { cookie: csrfCookie, token } = await getCsrf();
      const logoutRes = await request(server)
        .post('/auth/logout')
        .set('Cookie', `${cookies}; ${csrfCookie.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', token);

      expect(logoutRes.status).toBe(200);

      const meRes = await request(server)
        .get('/auth/me')
        .set('Cookie', cookies);
      expect(meRes.status).toBe(401);
    });
  });

  describe('CSRF contract', () => {
    // The frontend branches on `code` to refetch the token and retry once
    // (see frontend/src/shared/api/client.ts), so it must survive the
    // global exception filter.
    it('отдаёт 403 с машинным кодом CSRF_REJECTED без заголовка', async () => {
      const res = await request(server).post('/auth/logout');

      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        statusCode: 403,
        code: 'CSRF_REJECTED',
      });
      expect(typeof (res.body as { message: unknown }).message).toBe('string');
    });

    it('отдаёт 403 с кодом CSRF_REJECTED при несовпадении токена и cookie', async () => {
      const { cookie } = await getCsrf();
      const res = await request(server)
        .post('/auth/logout')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', 'stale-token');

      expect(res.status).toBe(403);
      expect((res.body as { code?: string }).code).toBe('CSRF_REJECTED');
    });

    it('не раскрывает код для внутренних ошибок', async () => {
      const res = await request(server).get('/auth/me');

      expect(res.status).toBe(401);
      expect(res.body).not.toHaveProperty('code');
    });
  });

  describe('POST /auth/refresh', () => {
    function cookieValue(cookies: string[], name: string): string {
      const found = cookies.find((c) => c.startsWith(`${name}=`)) ?? '';

      return found.split(';')[0] ?? '';
    }

    it('выдаёт новый access-токен по refresh-cookie, когда access истёк', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const issued = loginRes.headers['set-cookie'] as unknown as string[];
      const refreshCookie = cookieValue(issued, 'refresh_token');

      // Only the refresh cookie survives — the same state as an expired access token.
      const staleMe = await request(server)
        .get('/auth/me')
        .set('Cookie', refreshCookie);
      expect(staleMe.status).toBe(401);

      const { cookie: csrfCookie, token } = await getCsrf();
      const refreshRes = await request(server)
        .post('/auth/refresh')
        .set('Cookie', `${refreshCookie}; ${csrfCookie.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', token);

      expect(refreshRes.status).toBe(200);
      const renewed = refreshRes.headers['set-cookie'] as unknown as string[];
      const newAccess = cookieValue(renewed, 'access_token');
      expect(newAccess).not.toBe('access_token=');

      const meRes = await request(server)
        .get('/auth/me')
        .set('Cookie', newAccess);
      expect(meRes.status).toBe(200);
      expect((meRes.body as { user: { email: string } }).user.email).toBe(
        REGISTER_INPUT.email,
      );
    });

    it('возвращает 401 и чистит cookie при отсутствии refresh-токена', async () => {
      const { cookie: csrfCookie, token } = await getCsrf();
      const res = await request(server)
        .post('/auth/refresh')
        .set('Cookie', csrfCookie.split(';')[0] ?? '')
        .set('X-CSRF-Token', token);

      expect(res.status).toBe(401);
    });
  });

  describe('PATCH /auth/name', () => {
    it('меняет имя пользователя', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const cookies = (
        loginRes.headers['set-cookie'] as unknown as string[]
      ).join('; ');
      const { cookie: csrfCookie, token } = await getCsrf();

      const res = await request(server)
        .patch('/auth/name')
        .set('Cookie', `${cookies}; ${csrfCookie.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', token)
        .send({ name: 'New Name' });

      expect(res.status).toBe(200);
      expect((res.body as { user: { name: string } }).user.name).toBe(
        'New Name',
      );
    });

    it('возвращает 401 без авторизации', async () => {
      const { cookie, token } = await getCsrf();
      const res = await request(server)
        .patch('/auth/name')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({ name: 'New Name' });
      expect(res.status).toBe(401);
    });
  });

  describe('PATCH /auth/email + POST /auth/confirm-email (emailEnabled=false)', () => {
    it('устанавливает pendingEmail и подтверждает через пароль', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const cookies = (
        loginRes.headers['set-cookie'] as unknown as string[]
      ).join('; ');
      const { cookie: csrf1, token: t1 } = await getCsrf();

      const emailRes = await request(server)
        .patch('/auth/email')
        .set('Cookie', `${cookies}; ${csrf1.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', t1)
        .send({ email: 'new@example.com' });

      expect(emailRes.status).toBe(200);

      const user = await prisma.user.findFirst({
        where: { email: REGISTER_INPUT.email },
      });
      expect(user?.pendingEmail).toBe('new@example.com');

      const { cookie: csrf2, token: t2 } = await getCsrf();
      const confirmRes = await request(server)
        .post('/auth/confirm-email')
        .set('Cookie', `${cookies}; ${csrf2.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', t2)
        .send({ password: PASSWORD });

      expect(confirmRes.status).toBe(200);
      expect((confirmRes.body as { user: { email: string } }).user.email).toBe(
        'new@example.com',
      );

      const updated = await prisma.user.findFirst({
        where: { email: 'new@example.com' },
      });
      expect(updated?.pendingEmail).toBeNull();
    });

    it('возвращает 400 при неверном пароле подтверждения', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const cookies = (
        loginRes.headers['set-cookie'] as unknown as string[]
      ).join('; ');
      const { cookie: csrf1, token: t1 } = await getCsrf();

      await request(server)
        .patch('/auth/email')
        .set('Cookie', `${cookies}; ${csrf1.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', t1)
        .send({ email: 'new@example.com' });

      const { cookie: csrf2, token: t2 } = await getCsrf();
      const res = await request(server)
        .post('/auth/confirm-email')
        .set('Cookie', `${cookies}; ${csrf2.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', t2)
        .send({ password: 'wrongpassword' });

      expect(res.status).toBe(400);
      expect((res.body as { code: string }).code).toBe('INVALID_PASSWORD');
    });

    it('возвращает 400 если нет pendingEmail', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const cookies = (
        loginRes.headers['set-cookie'] as unknown as string[]
      ).join('; ');
      const { cookie, token } = await getCsrf();

      const res = await request(server)
        .post('/auth/confirm-email')
        .set('Cookie', `${cookies}; ${cookie.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', token)
        .send({ password: PASSWORD });

      expect(res.status).toBe(400);
      expect((res.body as { code: string }).code).toBe('NO_PENDING_EMAIL');
    });
  });

  describe('PATCH /auth/password', () => {
    it('меняет пароль и завершает другие сессии', async () => {
      await register();
      await verifyAndSetPassword();

      const session1 = (await login()).headers[
        'set-cookie'
      ] as unknown as string[];
      const session2 = (await login()).headers[
        'set-cookie'
      ] as unknown as string[];

      const s1Cookies = session1.join('; ');
      const s2Cookies = session2.join('; ');

      const { cookie: csrfCookie, token } = await getCsrf();
      const res = await request(server)
        .patch('/auth/password')
        .set('Cookie', `${s1Cookies}; ${csrfCookie.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', token)
        .send({ currentPassword: PASSWORD, newPassword: 'newpassword123' });

      expect(res.status).toBe(200);

      // Session 1 (current) must still work.
      const me1 = await request(server)
        .get('/auth/me')
        .set('Cookie', s1Cookies);
      expect(me1.status).toBe(200);

      // Session 2 (other) must be revoked.
      const me2 = await request(server)
        .get('/auth/me')
        .set('Cookie', s2Cookies);
      expect(me2.status).toBe(401);
    });

    it('возвращает 400 при неверном текущем пароле', async () => {
      await register();
      await verifyAndSetPassword();
      const loginRes = await login();
      const cookies = (
        loginRes.headers['set-cookie'] as unknown as string[]
      ).join('; ');
      const { cookie, token } = await getCsrf();

      const res = await request(server)
        .patch('/auth/password')
        .set('Cookie', `${cookies}; ${cookie.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', token)
        .send({
          currentPassword: 'wrongpassword',
          newPassword: 'newpassword123',
        });

      expect(res.status).toBe(400);
      expect((res.body as { code: string }).code).toBe('INVALID_PASSWORD');
    });
  });

  describe('POST /auth/logout-all', () => {
    it('инвалидирует все сессии пользователя', async () => {
      await register();
      await verifyAndSetPassword();
      const firstCookies = (
        (await login()).headers['set-cookie'] as unknown as string[]
      ).join('; ');
      const secondCookies = (
        (await login()).headers['set-cookie'] as unknown as string[]
      ).join('; ');

      const { cookie: csrfCookie, token } = await getCsrf();
      const res = await request(server)
        .post('/auth/logout-all')
        .set('Cookie', `${secondCookies}; ${csrfCookie.split(';')[0] ?? ''}`)
        .set('X-CSRF-Token', token);
      expect(res.status).toBe(200);

      for (const cookies of [firstCookies, secondCookies]) {
        const meRes = await request(server)
          .get('/auth/me')
          .set('Cookie', cookies);
        expect(meRes.status).toBe(401);
      }
    });
  });
});
