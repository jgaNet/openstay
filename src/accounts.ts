import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { FastifyInstance } from 'fastify';
import { BOOKING, conditionsOf, historyOf, presentBooking, presentQuote } from './bookings';
import { iso, today } from './dates';
import { all, Database, one, run, transaction } from './db';
import { bodyOf, notAllowed, signedIn, string, strings } from './http';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const ROLES = ['traveller', 'host'];

async function hash(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 32)).toString('hex')}`;
}

async function matches(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':');
  const derived = await derive(password, Buffer.from(salt, 'hex'), 32);
  return timingSafeEqual(derived, Buffer.from(key, 'hex'));
}

/** A hash to compare against when no account has the email, so both refusals take as long. */
const nobody = hash('nobody-has-this-password');

export function accountRoutes(app: FastifyInstance, db: Database) {
  app.post('/accounts', async (request, reply) => {
    const body = bodyOf(request);
    const email = string(body, 'email');
    const password = string(body, 'password');
    const roles = strings(body, 'roles');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw notAllowed('invalid-email');
    if ([...password].length < 8) throw notAllowed('password-too-short');
    if (roles.length === 0) throw notAllowed('no-role');
    if (roles.some(role => !ROLES.includes(role))) throw notAllowed('unknown-role');
    const passwordHash = await hash(password);
    const id = randomUUID();
    await transaction(db, async () => {
      if (await one(db, 'SELECT id FROM accounts WHERE email_key = ?', email.toLowerCase()))
        throw notAllowed('email-already-used');
      await run(
        db,
        'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        email,
        email.toLowerCase(),
        passwordHash,
        JSON.stringify([...new Set(roles)]),
        Date.now(),
      );
    });
    return reply.code(201).send({ id });
  });

  app.post('/accounts/login', async (request, reply) => {
    const body = bodyOf(request);
    const email = string(body, 'email');
    const password = string(body, 'password');
    const row = await one(db, 'SELECT id, password_hash FROM accounts WHERE email_key = ?', email.toLowerCase());
    const valid = await matches(password, row ? String(row.password_hash) : await nobody);
    if (!row || !valid) return reply.code(401).send({ error: 'invalid-credentials' });
    const token = randomBytes(32).toString('base64url');
    await transaction(db, () =>
      run(
        db,
        'INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, ?)',
        token,
        String(row.id),
        Date.now(),
      ),
    );
    return { token };
  });

  app.get('/accounts/me', async request => {
    const caller = await signedIn(db, request);
    return { id: caller.id, email: caller.email, roles: caller.roles };
  });

  /**
   * Everything OpenStay holds about the caller as a traveller (request 49): the account without its
   * password, their bookings with their history and conditions, their quotes, holds, favourites and
   * receipts. Nothing of anyone else's, and a host's contact only where the booking shows it.
   */
  app.get('/accounts/me/export', async request => {
    const caller = await signedIn(db, request);
    const account = (await one(db, 'SELECT id, email, roles, created_at FROM accounts WHERE id = ?', caller.id))!;
    const bookings = await all(db, `${BOOKING} WHERE b.traveller_id = ? ORDER BY b.created_at, b.seq`, caller.id);
    return {
      account: {
        id: account.id,
        email: account.email,
        roles: JSON.parse(String(account.roles)) as string[],
        createdAt: iso(Number(account.created_at)),
      },
      bookings: await Promise.all(
        bookings.map(async booking => ({
          ...(await presentBooking(db, booking, caller)),
          history: await historyOf(db, booking),
          conditions: await conditionsOf(db, String(booking.id)),
        })),
      ),
      quotes: (await all(db, 'SELECT * FROM quotes WHERE traveller_id = ? ORDER BY created_at, seq', caller.id)).map(
        presentQuote,
      ),
      holds: (await all(db, 'SELECT * FROM holds WHERE traveller_id = ? ORDER BY created_at, seq', caller.id)).map(
        hold => ({
          id: hold.id,
          listingId: hold.listing_id,
          checkIn: hold.check_in,
          checkOut: hold.check_out,
          guests: hold.guests,
          expiresAt: iso(Number(hold.expires_at)),
          ended: hold.ended_at === null ? null : { at: iso(Number(hold.ended_at)), how: hold.ended_how },
        }),
      ),
      favourites: (
        await all(
          db,
          `SELECT l.id, l.title, l.city, f.saved_at FROM favourites f JOIN listings l ON l.id = f.listing_id
           WHERE f.account_id = ? ORDER BY f.saved_at, f.seq`,
          caller.id,
        )
      ).map(row => ({ listingId: row.id, title: row.title, city: row.city, savedAt: iso(Number(row.saved_at)) })),
      receipts: (await all(db, 'SELECT * FROM receipts WHERE traveller_id = ? ORDER BY number', caller.id)).map(
        receipt => ({
          number: Number(receipt.number),
          kind: receipt.kind,
          bookingId: receipt.booking_id,
          amount: Number(receipt.amount),
          at: iso(Number(receipt.at)),
        }),
      ),
    };
  });

  /**
   * An account closes itself (request 50), unless it has a stay to come, as traveller or as host. Its
   * email and password go (it no longer signs in, and the email is free), its listings are archived,
   * its holds and favourites are gone; its bookings and the money's record stay, saying nothing of it.
   */
  app.post('/accounts/me/close', async (request, reply) => {
    const caller = await signedIn(db, request);
    await transaction(db, async () => {
      const now = Date.now();
      const coming = await one(
        db,
        `SELECT id FROM bookings WHERE (traveller_id = ? OR host_id = ?) AND check_out > ?
           AND (status = 'confirmed' OR (status = 'requested' AND expires_at > ?)) LIMIT 1`,
        caller.id,
        caller.id,
        today(now),
        now,
      );
      if (coming) throw notAllowed('stay-to-come');
      await run(
        db,
        `UPDATE accounts SET email = '', email_key = ?, password_hash = '', closed_at = ? WHERE id = ?`,
        `closed:${caller.id}`,
        now,
        caller.id,
      );
      await run(db, 'DELETE FROM sessions WHERE account_id = ?', caller.id);
      await run(db, `UPDATE listings SET status = 'archived' WHERE host_id = ?`, caller.id);
      await run(db, 'DELETE FROM holds WHERE traveller_id = ?', caller.id);
      await run(db, 'DELETE FROM favourites WHERE account_id = ?', caller.id);
    });
    return reply.code(204).send();
  });
}
