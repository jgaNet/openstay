import { Event, publicName } from '@Architecture/Domain';

/** A detail a fact of the listing keeps in its history: the words or the choice the fact was about (ADR 167). */
export type ListingChangeDetail = string | number | boolean | null;

/**
 * One change of a listing, as its history keeps it (ADR 167): the fact by its public name, the account that made it — the host,
 * a manager of its organisation or an administrator — or `null` when the platform made it on its own, and the few details of the
 * fact a reader understands. When it happened is the repository's to stamp, with the one clock, when it stores it.
 */
export interface ListingChange {
  fact: string;
  by: string | null;
  details: Record<string, ListingChangeDetail>;
}

/** Facts that are the mechanics of another one, and that a history would only repeat: a link opened, documents dropped with a decision. */
const UNTOLD = new Set(['PhotoUploadLinkOpened', 'PhotoUploadLinkClosed', 'VerificationDocumentsDiscarded']);

/** The payload fields worth reading again in a history: a mode, a language, a reason, a decision — never an id, a key or a secret. */
const TOLD_DETAILS = [
  'mode',
  'visibility',
  'language',
  'currency',
  'free',
  'reason',
  'note',
  'outcome',
  'wording',
] as const;

/** The change a fact the listing records makes in its history, or `null` for a fact the history does not tell. */
export function listingChangeOf(event: Event<unknown>, by: string | null): ListingChange | null {
  const fact = publicName(event);
  if (UNTOLD.has(fact)) return null;
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const details: Record<string, ListingChangeDetail> = {};
  for (const key of TOLD_DETAILS) {
    const value = payload[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) {
      if (key in payload) details[key] = value;
    }
  }
  return { fact, by, details };
}

/** A change as the listing's history stores it: with when it happened, `null` for one the store never knew the time of (ADR 167). */
export interface ListingChangeView extends ListingChange {
  at: string | null;
}
