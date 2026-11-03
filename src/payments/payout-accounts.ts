import type { Database } from '../database';
import type { Account } from '../accounts/accounts';
import { HttpError } from '../http';
import { isPayoutAccountStatus, PaymentProvider, PayoutAccountStatus } from './provider';
import type { ProviderEvent } from './webhooks';

/** A host's payout account as the host reads it. `id` is the provider's id for the account. */
export interface PayoutAccount {
  id: string;
  status: PayoutAccountStatus;
  onboardingUrl: string;
}

interface PayoutAccountRow {
  id: string;
  status: PayoutAccountStatus;
  onboarding_url: string;
}

/**
 * The payout accounts hosts open with the payment provider, so that they can be paid. A host has one at most: opening
 * one again gives the account already open. An account is `pending` until the provider's `account.updated` webhook says
 * it is `enabled` or `disabled`; nothing else changes its status, and OpenStay never asks the provider for it.
 */
export class PayoutAccounts {
  /** `provider` is `undefined` on a server with no provider: what needs one is refused, and the rest works. */
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /**
   * Gives the host's payout account, opening it with the provider first if there is none. `created` says whether this
   * call opened it. Only a host may: anyone else is `403`. Opening one needs the provider, and is `503` without one.
   */
  async open(actor: Account): Promise<{ account: PayoutAccount; created: boolean }> {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host can open a payout account');
    }
    const existing = await this.find(actor.id);
    if (existing !== undefined) {
      return { account: existing, created: false };
    }
    if (this.provider === undefined) {
      throw new HttpError(503, 'payouts are not set up: the server has no payment provider');
    }
    // The key is the host's own, so a request repeated after a failure gets the account the provider already opened.
    const opened = await this.provider.openAccount(actor.id, `payout-account:${actor.id}`);
    // Two requests for one host may both reach the provider; the provider gives them the same account, and the first
    // row kept is the one both read.
    const inserted = await this.database.run(
      `INSERT INTO payout_accounts (id, host_id, status, onboarding_url, status_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)
       ON CONFLICT DO NOTHING`,
      [opened.id, actor.id, opened.status, opened.onboardingUrl, new Date().toISOString()],
    );
    const account = await this.find(actor.id);
    if (account === undefined) {
      throw new Error(`the payout account ${opened.id} could not be kept`);
    }
    return { account, created: inserted.changes === 1 };
  }

  /** The host's payout account. Only the host reads it; a host with none is `404`, and anyone else is `403`. */
  async read(actor: Account): Promise<PayoutAccount> {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host can read a payout account');
    }
    const account = await this.find(actor.id);
    if (account === undefined) {
      throw new HttpError(404, 'you have no payout account yet');
    }
    return account;
  }

  /**
   * Applies a webhook event from the provider. Only `account.updated` changes a payout account, and only its status; any
   * other event, and one for an account not kept here, changes nothing. An event created before the one that last set
   * the status is ignored, so an event the provider delivered late does not undo a newer one.
   */
  async apply(event: ProviderEvent): Promise<void> {
    if (event.type !== 'account.updated') {
      return;
    }
    const { id, status } = event.data;
    if (typeof id !== 'string' || !isPayoutAccountStatus(status)) {
      return;
    }
    await this.database.run(
      `UPDATE payout_accounts SET status = ?, status_at = ?
        WHERE id = ? AND (status_at IS NULL OR status_at <= ?)`,
      [status, event.created, id, event.created],
    );
  }

  private async find(hostId: string): Promise<PayoutAccount | undefined> {
    const row = await this.database.get<PayoutAccountRow>(
      'SELECT id, status, onboarding_url FROM payout_accounts WHERE host_id = ?',
      [hostId],
    );
    if (row === undefined) {
      return undefined;
    }
    return { id: row.id, status: row.status, onboardingUrl: row.onboarding_url };
  }
}
