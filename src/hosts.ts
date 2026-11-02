import { FastifyInstance, FastifyRequest } from 'fastify';
import { nights } from './dates';
import { all, Database, transaction } from './db';
import { bodyOf, Caller, forbidden, integer, notAllowed, notFound, signedIn, strings } from './http';
import { BOOKING, presentBooking } from './bookings';
import { block, changeable, ensureBlockable, findListing, range, readRange, setSeason } from './listings';

/**
 * A host's own routes (requests 21 and 22): their dashboard, and changes to several of their
 * calendars at once. They cover the listings the caller hosts, and nothing an organisation gives
 * (request 24).
 */
export function hostRoutes(app: FastifyInstance, db: Database) {
  const host = async (request: FastifyRequest): Promise<Caller> => {
    const caller = await signedIn(db, request);
    if (!caller.roles.includes('host')) throw forbidden('not-a-host');
    return caller;
  };

  app.get('/hosts/me/bookings', async request => {
    const caller = await host(request);
    const { from, to } = readRange(request);
    return (
      await all(
        db,
        `${BOOKING} WHERE b.host_id = ? AND b.check_in < ? AND b.check_out > ?
         AND (b.status = 'confirmed' OR (b.status = 'requested' AND b.expires_at > ?))
       ORDER BY b.check_in, b.listing_id, b.id`,
        caller.id,
        to,
        from,
        Date.now(),
      )
    ).map(row => presentBooking(row, caller));
  });

  app.get('/hosts/me/occupancy', async request => {
    const caller = await host(request);
    const { from, to } = readRange(request);
    const range = nights(from, to);
    const listings = await all(db, 'SELECT id FROM listings WHERE host_id = ? ORDER BY id', caller.id);
    const occupancy = [];
    for (const listing of listings) {
      const listingId = String(listing.id);
      const blocked = new Set(
        (
          await all(
            db,
            'SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?',
            listingId,
            from,
            to,
          )
        ).map(row => String(row.night)),
      );
      const booked = new Set<string>();
      for (const row of await all(
        db,
        `SELECT check_in, check_out FROM bookings WHERE listing_id = ? AND status = 'confirmed'
           AND check_in < ? AND check_out > ?`,
        listingId,
        to,
        from,
      ))
        for (const night of nights(String(row.check_in), String(row.check_out)))
          if (night >= from && night < to && !blocked.has(night)) booked.add(night);
      const availableNights = range.length - blocked.size;
      occupancy.push({
        listingId,
        availableNights,
        bookedNights: booked.size,
        occupancy: availableNights === 0 ? 0 : Math.floor((booked.size * 100) / availableNights),
      });
    }
    return occupancy;
  });

  /**
   * Applies `work` to every listing named, all or nothing: nothing changes when one of them does not
   * exist, is not one the caller hosts, or cannot take the change.
   */
  const everywhere = async (
    request: FastifyRequest,
    listingIds: string[],
    work: (listingId: string) => Promise<void>,
  ) => {
    const caller = await host(request);
    if (listingIds.length === 0) throw notAllowed('no-listing');
    await transaction(db, async () => {
      for (const id of new Set(listingIds)) {
        const listing = await findListing(db, id);
        if (!listing) throw notFound();
        if (listing.host_id !== caller.id) throw forbidden('not-the-host');
        changeable(listing);
        await work(id);
      }
    });
  };

  app.post('/hosts/me/block', async (request, reply) => {
    const body = bodyOf(request);
    const listingIds = strings(body, 'listingIds');
    const { from, to } = range(body);
    await everywhere(request, listingIds, async id => {
      await ensureBlockable(db, id, from, to);
      await block(db, id, from, to);
    });
    return reply.code(204).send();
  });

  app.post('/hosts/me/seasonal-prices', async (request, reply) => {
    const body = bodyOf(request);
    const listingIds = strings(body, 'listingIds');
    const { from, to } = range(body);
    const nightlyPrice = integer(body, 'nightlyPrice');
    if (nightlyPrice < 100) throw notAllowed('invalid-nightly-price');
    await everywhere(request, listingIds, id => setSeason(db, id, from, to, nightlyPrice));
    return reply.code(204).send();
  });
}
