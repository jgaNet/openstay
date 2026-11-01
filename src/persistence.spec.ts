import { freePort, startServer, temporaryDatabase } from './testing';

describe('persistence', () => {
  it('finds every account and token again after an abrupt stop and a restart on the same file', async () => {
    const database = temporaryDatabase();
    const port = await freePort();
    const base = `http://127.0.0.1:${port}/v1`;
    const post = (path: string, body: unknown) =>
      fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    let server = await startServer(database.path, port);
    const { id } = await (
      await post('/accounts', { email: 'ana@example.com', password: 'secret-pass', roles: ['host'] })
    ).json();
    const { token } = await (
      await post('/accounts/login', { email: 'ana@example.com', password: 'secret-pass' })
    ).json();
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill('SIGKILL');
    await exited;

    server = await startServer(database.path, port);
    try {
      const me = await fetch(`${base}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
      expect(me.status).toBe(200);
      expect(await me.json()).toEqual({ id, email: 'ana@example.com', roles: ['host'] });
      expect((await post('/accounts/login', { email: 'ana@example.com', password: 'secret-pass' })).status).toBe(200);
      expect(
        (await post('/accounts', { email: 'ANA@example.com', password: 'secret-pass', roles: ['host'] })).status,
      ).toBe(409);
    } finally {
      const stopped = new Promise(resolve => server.once('exit', resolve));
      server.kill('SIGKILL');
      await stopped;
      database.remove();
    }
  });
});
