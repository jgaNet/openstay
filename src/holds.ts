import { randomUUID } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { isDate, iso } from './dates';
import { all, Database, one, run, transaction } from './db';
import { bodyOf, forbidden, integer, notAllowed, notFound, signedIn, string } from './http';
import { RUNNING } from './listings';
import { assessStay } from './stays';

/** The most stays a traveller holds at a time (request 20). */
const MAX_HOLDS = 3;

/**
 * Holds (request 20): a traveller holds nights while deciding. A hold runs until its traveller
 * releases it, books a stay sharing a night with it, or its time passes; while it runs, its nights are
 * taken for everyone else (see `takenNights`).
 */
export function holdRoutes(app: FastifyInstance, db: Database, { holdTtlSeconds }: { holdTtlSeconds: number }) {
  app.post('/holds', async (request, reply) => {
    const caller = await signedIn(db, request);
    if (!caller.roles.includes('traveller')) throw forbidden('not-a-traveller');
    const body = bodyOf(request);
    const listingId = string(body, 'listingId');
    const checkIn = string(body, 'checkIn');
    const checkOut = string(body, 'checkOut');
    const guests = integer(body, 'guests');
    if (!isDate(checkIn) || !isDate(checkOut)) throw notAllowed('invalid-date');
    const id = randomUUID();
    await transaction(db, async () => {
      const now = Date.now();
      // Refused for everything a quote would refuse, the nights others hold or booked included.
      await assessStay(db, caller, { listingId, checkIn, checkOut, guests }, { now });
      const running = await one(
        db,
        `SELECT COUNT(*) AS n FROM holds WHERE traveller_id = ? AND ${RUNNING}`,
        caller.id,
        now,
      );
      if (Number(running?.n) >= MAX_HOLDS) throw notAllowed('too-many-holds');
      await run(
        db,
        `INSERT INTO holds (id, traveller_id, listing_id, check_in, check_out, guests, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        caller.id,
        listingId,
        checkIn,
        checkOut,
        guests,
        now + holdTtlSeconds * 1000,
        now,
      );
    });
    return reply.code(201).send({ id });
  });

  app.post('/holds/:id/release', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await transaction(db, async () => {
      const now = Date.now();
      const hold = await one(db, 'SELECT * FROM holds WHERE id = ?', id);
      if (!hold || hold.traveller_id !== caller.id) throw notFound();
      if (hold.ended_at !== null || Number(hold.expires_at) <= now) throw notAllowed('hold-ended');
      await run(db, `UPDATE holds SET ended_at = ?, ended_how = 'released' WHERE id = ?`, now, id);
    });
    return reply.code(204).send();
  });

  app.get('/holds/mine', async request => {
    const caller = await signedIn(db, request);
    return (
      await all(
        db,
        `SELECT * FROM holds WHERE traveller_id = ? AND ${RUNNING} ORDER BY created_at DESC, rowid DESC`,
        caller.id,
        Date.now(),
      )
    ).map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      expiresAt: iso(Number(row.expires_at)),
    }));
  });
}
