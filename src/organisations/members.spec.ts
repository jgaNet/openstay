import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

interface Account {
  id: string;
  email: string;
  token: string;
}

const NOWHERE = '00000000-0000-4000-8000-000000000000';

describe('members of an organisation', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-members-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<Account> {
    const email = `member${++accountCount}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  async function organisationOf(owner: Account, name = 'Harbour Stays Ltd'): Promise<string> {
    const created = await request('POST', '/organisations', { token: owner.token, body: { name } });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  const addMember = (organisationId: string, body: unknown, token?: string) =>
    request('POST', `/organisations/${organisationId}/members`, { token, body });
  const removeMember = (organisationId: string, accountId: string, token?: string) =>
    request('POST', `/organisations/${organisationId}/members/${accountId}/remove`, { token });
  const read = (organisationId: string, token?: string) =>
    request('GET', `/organisations/${organisationId}`, { token });

  describe('adding a member', () => {
    it('adds an account by its email as a manager, and the organisation lists it', async () => {
      await start();
      const owner = await host();
      const member = await accountWith(['host']);
      const organisation = await organisationOf(owner);

      const added = await addMember(organisation, { email: member.email, role: 'manager' }, owner.token);
      expect(added.status).toBe(201);
      expect(added.body).toEqual({ accountId: member.id, email: member.email, role: 'manager' });

      expect((await read(organisation, owner.token)).body.members).toEqual([
        { accountId: member.id, email: member.email, role: 'manager' },
      ]);
    });

    it('adds a viewer, and finds the account whatever the case and spaces of the email', async () => {
      await start();
      const owner = await host();
      const member = await traveller();
      const organisation = await organisationOf(owner);

      const added = await addMember(
        organisation,
        { email: `  ${member.email.toUpperCase()} `, role: 'viewer' },
        owner.token,
      );
      expect(added.status).toBe(201);
      expect(added.body).toEqual({ accountId: member.id, email: member.email, role: 'viewer' });
    });

    it('changes the role of a member by adding them again, answering 200 and keeping their place', async () => {
      await start();
      const owner = await host();
      const first = await traveller();
      const second = await traveller();
      const organisation = await organisationOf(owner);
      await addMember(organisation, { email: first.email, role: 'viewer' }, owner.token);
      await addMember(organisation, { email: second.email, role: 'viewer' }, owner.token);

      const changed = await addMember(organisation, { email: first.email, role: 'manager' }, owner.token);
      expect(changed.status).toBe(200);
      expect(changed.body).toEqual({ accountId: first.id, email: first.email, role: 'manager' });

      expect((await read(organisation, owner.token)).body.members).toEqual([
        { accountId: first.id, email: first.email, role: 'manager' },
        { accountId: second.id, email: second.email, role: 'viewer' },
      ]);
    });

    it('refuses a role other than manager or viewer with 422, and a missing one with 400', async () => {
      await start();
      const owner = await host();
      const member = await traveller();
      const organisation = await organisationOf(owner);

      const other = await addMember(organisation, { email: member.email, role: 'owner' }, owner.token);
      expect(other.status).toBe(422);
      expect(other.body).toEqual({ error: 'role must be manager or viewer' });
      expect((await addMember(organisation, { email: member.email }, owner.token)).status).toBe(400);
      expect((await addMember(organisation, { role: 'viewer' }, owner.token)).status).toBe(400);
      expect((await read(organisation, owner.token)).body.members).toEqual([]);
    });

    it('refuses the owner, who is no member, with 422', async () => {
      await start();
      const owner = await host();
      const organisation = await organisationOf(owner);

      const reply = await addMember(organisation, { email: owner.email, role: 'viewer' }, owner.token);
      expect(reply.status).toBe(422);
      expect(reply.body).toEqual({ error: 'the owner is no member and cannot be added' });
    });

    it('refuses an email no account has with 404', async () => {
      await start();
      const owner = await host();
      const organisation = await organisationOf(owner);

      const reply = await addMember(organisation, { email: 'nobody@example.com', role: 'viewer' }, owner.token);
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'no account has that email' });
    });

    it('refuses a member adding one with 403, and anyone else with 404', async () => {
      await start();
      const owner = await host();
      const member = await traveller();
      const stranger = await traveller();
      const organisation = await organisationOf(owner);
      await addMember(organisation, { email: member.email, role: 'manager' }, owner.token);

      const byMember = await addMember(organisation, { email: stranger.email, role: 'viewer' }, member.token);
      expect(byMember.status).toBe(403);
      expect(byMember.body).toEqual({ error: 'only its owner can change its members' });
      expect((await addMember(organisation, { email: stranger.email, role: 'viewer' }, stranger.token)).status).toBe(
        404,
      );
      expect((await addMember(NOWHERE, { email: stranger.email, role: 'viewer' }, owner.token)).status).toBe(404);
    });

    it('refuses a request with no token with 401', async () => {
      await start();
      const owner = await host();
      const member = await traveller();
      const organisation = await organisationOf(owner);
      const reply = await addMember(organisation, { email: member.email, role: 'viewer' });
      expect(reply.status).toBe(401);
      expect(reply.body).toEqual({ error: 'sign in to manage organisations' });
    });
  });

  describe('reading an organisation with its members', () => {
    it('shows the members to the owner and to every member, but not to anyone else', async () => {
      await start();
      const owner = await host();
      const manager = await traveller();
      const viewer = await traveller();
      const outsider = await traveller();
      const organisation = await organisationOf(owner);
      await addMember(organisation, { email: manager.email, role: 'manager' }, owner.token);
      await addMember(organisation, { email: viewer.email, role: 'viewer' }, owner.token);

      const expected = {
        id: organisation,
        name: 'Harbour Stays Ltd',
        ownerId: owner.id,
        listingIds: [],
        members: [
          { accountId: manager.id, email: manager.email, role: 'manager' },
          { accountId: viewer.id, email: viewer.email, role: 'viewer' },
        ],
      };
      expect(await read(organisation, owner.token)).toEqual({ status: 200, body: expected });
      expect(await read(organisation, manager.token)).toEqual({ status: 200, body: expected });
      expect(await read(organisation, viewer.token)).toEqual({ status: 200, body: expected });
      expect(await read(organisation, outsider.token)).toEqual({
        status: 404,
        body: { error: 'no such organisation' },
      });
    });

    it('is empty of members for an organisation with none', async () => {
      await start();
      const owner = await host();
      const organisation = await organisationOf(owner);
      expect((await read(organisation, owner.token)).body.members).toEqual([]);
    });
  });

  describe('removing a member', () => {
    it('removes them at once: they answer the member removed, and no longer read the organisation', async () => {
      await start();
      const owner = await host();
      const member = await traveller();
      const organisation = await organisationOf(owner);
      await addMember(organisation, { email: member.email, role: 'viewer' }, owner.token);
      expect((await read(organisation, member.token)).status).toBe(200);

      const removed = await removeMember(organisation, member.id, owner.token);
      expect(removed.status).toBe(200);
      expect(removed.body).toEqual({ accountId: member.id, email: member.email, role: 'viewer' });

      expect((await read(organisation, member.token)).status).toBe(404);
      expect((await read(organisation, owner.token)).body.members).toEqual([]);
    });

    it('refuses an account that is not a member, the owner included, with 404', async () => {
      await start();
      const owner = await host();
      const stranger = await traveller();
      const organisation = await organisationOf(owner);

      const notMember = await removeMember(organisation, stranger.id, owner.token);
      expect(notMember.status).toBe(404);
      expect(notMember.body).toEqual({ error: 'no such member' });
      expect((await removeMember(organisation, owner.id, owner.token)).status).toBe(404);
    });

    it('refuses a member removing another with 403, and anyone else with 404', async () => {
      await start();
      const owner = await host();
      const manager = await traveller();
      const viewer = await traveller();
      const organisation = await organisationOf(owner);
      await addMember(organisation, { email: manager.email, role: 'manager' }, owner.token);
      await addMember(organisation, { email: viewer.email, role: 'viewer' }, owner.token);

      const byMember = await removeMember(organisation, viewer.id, manager.token);
      expect(byMember.status).toBe(403);
      expect(byMember.body).toEqual({ error: 'only its owner can change its members' });
      expect((await removeMember(organisation, viewer.id, await traveller().then(a => a.token))).status).toBe(404);
      expect((await read(organisation, viewer.token)).status).toBe(200);
    });

    it('lets the owner add the same account again afterwards', async () => {
      await start();
      const owner = await host();
      const member = await traveller();
      const organisation = await organisationOf(owner);
      await addMember(organisation, { email: member.email, role: 'manager' }, owner.token);
      await removeMember(organisation, member.id, owner.token);

      const again = await addMember(organisation, { email: member.email, role: 'viewer' }, owner.token);
      expect(again.status).toBe(201);
      expect((await read(organisation, member.token)).body.members).toEqual([
        { accountId: member.id, email: member.email, role: 'viewer' },
      ]);
    });
  });
});
