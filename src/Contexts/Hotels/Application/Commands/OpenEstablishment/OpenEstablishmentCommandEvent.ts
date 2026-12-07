import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for an establishment of the organisation to be opened, a draft. Its city, country and currency are said once, here; the
 * currency left out is the euro. Its answer is the new establishment's id.
 */
export class OpenEstablishmentCommandEvent extends CommandEvent<{
  organisationId: string;
  name: string;
  description: string;
  address: string;
  city: string;
  country: string;
  currency?: string;
  receptionHours?: { from: string; to: string } | null;
  /** The language its description is written in, a tag (`fr`); left out, none (ADR 126). */
  language?: string;
}> {}
