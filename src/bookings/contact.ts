import type { Account, AccountStore } from '../accounts/account-store';
import type { Booking } from './booking';

/** The other party's contact details, shown once a stay is agreed. */
export interface Contact {
  readonly email: string;
}

/**
 * The contact of the other party of a booking, as `account` may see it. A stay is agreed once it is confirmed; a
 * cancelled or lapsed booking was confirmed first, since only a confirmed one is cancelled or lapses, so it stays agreed.
 * Before that, a waiting, declined or expired request shows no contact. A closed account is found by no lookup, so its
 * contact is never shown. Returns undefined when there is none to show.
 */
export async function contactFor(
  booking: Booking,
  account: Account,
  accounts: AccountStore,
): Promise<Contact | undefined> {
  if (booking.status !== 'confirmed' && booking.status !== 'cancelled' && booking.status !== 'lapsed') {
    return undefined;
  }
  const otherId = booking.travellerId === account.id ? booking.hostId : booking.travellerId;
  const other = await accounts.findById(otherId);
  return other && { email: other.email };
}
