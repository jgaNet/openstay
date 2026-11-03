import type { FastifyInstance } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import type { PaymentProvider } from './payment-provider';
import { ProviderError } from './payment-provider';
import type { PayoutAccount, PayoutAccountStore } from './payout-account-store';

/** What a host sees of their payout account. */
function viewOf(account: PayoutAccount): { id: string; status: string; onboardingUrl: string } {
  return { id: account.id, status: account.status, onboardingUrl: account.onboardingUrl };
}

/**
 * Registers the payout account routes on `api`, which is already under the API prefix. A host has one payout account,
 * with the payment provider, to be paid through: it is opened once and kept, and only its host reads it. Without a
 * `provider`, opening one is refused, as nothing can be opened; reading one is not.
 */
export function registerPayoutAccountRoutes(
  api: FastifyInstance,
  payouts: PayoutAccountStore,
  provider: PaymentProvider | undefined,
  accounts: AccountStore,
): void {
  // Opening: an account the host has is given back as it is, with 200. Otherwise the provider opens one, keyed by the
  // host so that asking again, even at once, gets the same account from the provider, and it is kept: 201.
  api.post('/hosts/me/payout-account', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return reply.code(403).send({ error: 'only a host can do this' });
    }
    const existing = await payouts.findByHost(account.id);
    if (existing) {
      return reply.code(200).send(viewOf(existing));
    }
    if (provider === undefined) {
      return reply.code(503).send({ error: 'payments are not set up on this server' });
    }
    try {
      const opened = await provider.openAccount(account.id, `payout-account:${account.id}`);
      const kept = await payouts.keep({
        id: opened.id,
        hostId: account.id,
        status: opened.status,
        onboardingUrl: opened.onboardingUrl,
      });
      return reply.code(201).send(viewOf(kept));
    } catch (error) {
      if (error instanceof ProviderError) {
        return reply
          .code(502)
          .send({ error: 'the payout account could not be opened at the payment provider; try again' });
      }
      throw error;
    }
  });

  // Reading: the host's own account, as the provider last said its status was. Nothing else changes it.
  api.get('/hosts/me/payout-account', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return reply.code(403).send({ error: 'only a host can do this' });
    }
    const existing = await payouts.findByHost(account.id);
    if (!existing) {
      return reply.code(404).send({ error: 'the host has no payout account' });
    }
    return reply.code(200).send(viewOf(existing));
  });
}
