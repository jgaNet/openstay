import { randomUUID } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { all, Database, one, Row, run, transaction } from './db';
import { bodyOf, Caller, forbidden, notAllowed, notFound, signedIn, string } from './http';
import { changeable, visibleListing } from './listings';

const ROLES = ['manager', 'viewer'];

/**
 * Organisations (requests 23 and 24): a host lets places as a company. Its owner moves listings they
 * host into it and brings in members, each a manager or a viewer of its listings (see `accessTo`).
 */
export function organisationRoutes(app: FastifyInstance, db: Database) {
  const present = async (organisation: Row) => ({
    id: organisation.id,
    name: organisation.name,
    ownerId: organisation.owner_id,
    listingIds: (
      await all(
        db,
        'SELECT id FROM listings WHERE organisation_id = ? ORDER BY created_at DESC, seq DESC',
        String(organisation.id),
      )
    ).map(row => row.id),
    members: (
      await all(
        db,
        `SELECT m.account_id, a.email, m.role FROM organisation_members m JOIN accounts a ON a.id = m.account_id
       WHERE m.organisation_id = ? ORDER BY m.added_at, m.seq`,
        String(organisation.id),
      )
    ).map(row => ({ accountId: row.account_id, email: row.email || null, role: row.role })),
  });

  /** The organisation, when the caller is its owner or a member; a 404 otherwise. */
  const visibleOrganisation = async (id: string, caller: Caller) => {
    const organisation = await one(db, 'SELECT * FROM organisations WHERE id = ?', id);
    if (!organisation) throw notFound();
    const member = await one(
      db,
      'SELECT role FROM organisation_members WHERE organisation_id = ? AND account_id = ?',
      id,
      caller.id,
    );
    if (organisation.owner_id !== caller.id && !member) throw notFound();
    return organisation;
  };

  /** The organisation, when the caller is its owner: a 404 when they cannot see it, a 403 when they are a member. */
  const ownOrganisation = async (id: string, caller: Caller) => {
    const organisation = await visibleOrganisation(id, caller);
    if (organisation.owner_id !== caller.id) throw forbidden('not-the-owner');
    return organisation;
  };

  app.post('/organisations', async (request, reply) => {
    const caller = await signedIn(db, request);
    if (!caller.roles.includes('host')) throw forbidden('not-a-host');
    const name = string(bodyOf(request), 'name');
    const length = [...name].length;
    if (length < 1 || length > 100 || name.trim() === '') throw notAllowed('invalid-name');
    const id = randomUUID();
    await transaction(
      db,
      async () =>
        await run(
          db,
          'INSERT INTO organisations (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)',
          id,
          name,
          caller.id,
          Date.now(),
        ),
    );
    return reply.code(201).send({ id });
  });

  app.get('/organisations/mine', async request => {
    const caller = await signedIn(db, request);
    return Promise.all(
      (
        await all(db, 'SELECT * FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, seq DESC', caller.id)
      ).map(present),
    );
  });

  app.get('/organisations/:id', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    return present(await visibleOrganisation(id, caller));
  });

  app.post('/listings/:id/move-to-organisation', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    const organisationId = string(bodyOf(request), 'organisationId');
    await transaction(db, async () => {
      // The owner moves a listing they host: neither a member nor anyone else does.
      const listing = await visibleListing(db, id, caller);
      if (listing.host_id !== caller.id) throw forbidden('not-the-host');
      await ownOrganisation(organisationId, caller);
      changeable(listing);
      if (listing.organisation_id) throw notAllowed('already-in-an-organisation');
      await run(db, 'UPDATE listings SET organisation_id = ? WHERE id = ?', organisationId, id);
    });
    return reply.code(204).send();
  });

  app.post('/organisations/:id/members', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    const body = bodyOf(request);
    const email = string(body, 'email');
    const role = string(body, 'role');
    await transaction(db, async () => {
      const organisation = await ownOrganisation(id, caller);
      if (!ROLES.includes(role)) throw notAllowed('invalid-role');
      const account = await one(db, 'SELECT id FROM accounts WHERE email_key = ?', email.toLowerCase());
      if (!account) throw notAllowed('no-such-account');
      if (account.id === organisation.owner_id) throw notAllowed('the-owner-is-no-member');
      await run(
        db,
        `INSERT INTO organisation_members (organisation_id, account_id, role, added_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (organisation_id, account_id) DO UPDATE SET role = excluded.role`,
        id,
        String(account.id),
        role,
        Date.now(),
      );
    });
    return reply.code(204).send();
  });

  app.post('/organisations/:id/members/:accountId/remove', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id, accountId } = request.params as { id: string; accountId: string };
    await transaction(db, async () => {
      await ownOrganisation(id, caller);
      const removed = await run(
        db,
        'DELETE FROM organisation_members WHERE organisation_id = ? AND account_id = ?',
        id,
        accountId,
      );
      if (removed === 0) throw notFound();
    });
    return reply.code(204).send();
  });
}
