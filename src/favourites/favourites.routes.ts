import type { FastifyInstance } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { canSee } from '../listings/listings.routes';
import { ListingStore } from '../listings/listing-store';
import type { OrganisationStore } from '../organisations/organisation-store';
import { FavouriteStore } from './favourite-store';

/** Registers the favourite routes on `api`, which is already under the API prefix. */
export function registerFavouriteRoutes(
  api: FastifyInstance,
  favourites: FavouriteStore,
  listings: ListingStore,
  accounts: AccountStore,
  organisations: OrganisationStore,
): void {
  // Saving: only a published listing can be saved. A listing its viewer may not see does not exist for them (404); one
  // they may see but that is not published, as the host sees a draft, cannot be saved (409). Saving one already saved
  // changes nothing and answers 204 as well.
  api.post<{ Params: { id: string } }>('/listings/:id/favourite', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    const listing = await listings.find(request.params.id);
    if (!listing || !(await canSee(listing, account, organisations))) {
      return reply.code(404).send({ error: 'there is no such listing' });
    }
    const notPublished = { error: 'only a published listing can be saved to favourites' };
    if (listing.status !== 'published' || !(await favourites.save(account.id, listing.id))) {
      return reply.code(409).send(notPublished);
    }
    return reply.code(204).send();
  });

  // Removing: any listing may be removed from the favourites, whatever its status now, since the list still shows it.
  // Removing one not saved, or one that does not exist, changes nothing and answers 204.
  api.post<{ Params: { id: string } }>('/listings/:id/unfavourite', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    await favourites.remove(account.id, request.params.id);
    return reply.code(204).send();
  });

  // The account's own favourites, the most recently saved first. A listing since suspended or archived is still in it.
  api.get('/favourites', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    return reply.code(200).send(await favourites.listOf(account.id));
  });
}
