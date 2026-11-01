import { startTestApplication, TestClient } from '../testing';

describe('accounts', () => {
  let client: TestClient;
  beforeEach(async () => {
    client = await startTestApplication();
  });
  afterEach(async () => {
    await client.close();
  });

  const signUp = (body: unknown) => client.request('POST', '/accounts', body);
  const login = (email: string, password: string) => client.request('POST', '/accounts/login', { email, password });

  describe('signing up', () => {
    it('creates an account and answers its id', async () => {
      const response = await signUp({ email: 'ana@example.com', password: 'secret-pass', roles: ['traveller'] });
      expect(response.status).toBe(201);
      expect(typeof response.body.id).toBe('string');
    });

    it.each([[['traveller']], [['host']], [['traveller', 'host']]])('accepts the roles %j', async roles => {
      const response = await signUp({ email: 'ana@example.com', password: 'secret-pass', roles });
      expect(response.status).toBe(201);
    });

    it.each([
      ['no body', undefined],
      ['an array body', []],
      ['no email', { password: 'secret-pass', roles: ['host'] }],
      ['no password', { email: 'ana@example.com', roles: ['host'] }],
      ['no roles', { email: 'ana@example.com', password: 'secret-pass' }],
      ['an email that is not a string', { email: 42, password: 'secret-pass', roles: ['host'] }],
      ['a password that is not a string', { email: 'ana@example.com', password: 12345678, roles: ['host'] }],
      ['roles that are not an array', { email: 'ana@example.com', password: 'secret-pass', roles: 'host' }],
      ['roles that are not strings', { email: 'ana@example.com', password: 'secret-pass', roles: [1] }],
    ])('refuses %s with 400', async (_case, body) => {
      expect((await signUp(body)).status).toBe(400);
    });

    it.each(['ana', 'ana@example', '@example.com', 'ana@', 'ana@@example.com', 'a na@example.com', ''])(
      'refuses the email %j with 422',
      async email => {
        expect((await signUp({ email, password: 'secret-pass', roles: ['host'] })).status).toBe(422);
      },
    );

    it('refuses a password shorter than 8 characters, and accepts one of 8', async () => {
      expect((await signUp({ email: 'a@example.com', password: '1234567', roles: ['host'] })).status).toBe(422);
      expect((await signUp({ email: 'a@example.com', password: '12345678', roles: ['host'] })).status).toBe(201);
    });

    it('refuses no role, and a role other than traveller or host, with 422', async () => {
      expect((await signUp({ email: 'a@example.com', password: 'secret-pass', roles: [] })).status).toBe(422);
      expect((await signUp({ email: 'a@example.com', password: 'secret-pass', roles: ['admin'] })).status).toBe(422);
      expect((await signUp({ email: 'a@example.com', password: 'secret-pass', roles: ['host', 'Host'] })).status).toBe(
        422,
      );
    });

    it('refuses an email already used, whatever its case, with 409', async () => {
      expect((await signUp({ email: 'Ana@Example.com', password: 'secret-pass', roles: ['host'] })).status).toBe(201);
      expect((await signUp({ email: 'ana@example.com', password: 'other-pass', roles: ['traveller'] })).status).toBe(
        409,
      );
      expect((await signUp({ email: 'ANA@EXAMPLE.COM', password: 'other-pass', roles: ['host'] })).status).toBe(409);
    });
  });

  describe('signing in', () => {
    beforeEach(async () => {
      await signUp({ email: 'ana@example.com', password: 'secret-pass', roles: ['traveller', 'host'] });
    });

    it('answers a token for the right email and password, whatever the email case', async () => {
      const response = await login('ANA@example.com', 'secret-pass');
      expect(response.status).toBe(200);
      expect(typeof response.body.token).toBe('string');
    });

    it('refuses a wrong password and an unknown email with the same answer', async () => {
      const wrongPassword = await login('ana@example.com', 'wrong-pass');
      const unknownEmail = await login('bob@example.com', 'secret-pass');
      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(wrongPassword.body).toEqual(unknownEmail.body);
    });

    it('refuses a body missing a field with 400', async () => {
      expect((await client.request('POST', '/accounts/login', { email: 'ana@example.com' })).status).toBe(400);
    });
  });

  describe('reading one’s account', () => {
    it('answers the signed-in account', async () => {
      const { body } = await signUp({
        email: 'Ana@example.com',
        password: 'secret-pass',
        roles: ['host', 'traveller'],
      });
      const { body: login1 } = await login('ana@example.com', 'secret-pass');
      const response = await client.request('GET', '/accounts/me', undefined, login1.token);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ id: body.id, email: 'Ana@example.com', roles: ['traveller', 'host'] });
    });

    it('answers each person their own account only', async () => {
      const ana = await signUp({ email: 'ana@example.com', password: 'secret-pass', roles: ['host'] });
      const bob = await signUp({ email: 'bob@example.com', password: 'secret-pass', roles: ['traveller'] });
      const anaToken = (await login('ana@example.com', 'secret-pass')).body.token;
      const bobToken = (await login('bob@example.com', 'secret-pass')).body.token;
      expect((await client.request('GET', '/accounts/me', undefined, anaToken)).body.id).toBe(ana.body.id);
      expect((await client.request('GET', '/accounts/me', undefined, bobToken)).body.id).toBe(bob.body.id);
    });

    it('refuses a request without a token, or with one that proves nothing, with 401', async () => {
      expect((await client.request('GET', '/accounts/me')).status).toBe(401);
      expect((await client.request('GET', '/accounts/me', undefined, 'made-up')).status).toBe(401);
    });
  });
});
