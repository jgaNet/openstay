import { isRecord, Problem } from '../listings/listing-description';

export const MAX_NAME_LENGTH = 100;

/** An organisation a host runs its listings through. Its owner is the host who created it. */
export interface Organisation {
  readonly id: string;
  readonly name: string;
  readonly ownerId: string;
  /** The listings moved into the organisation, the most recently created first. */
  readonly listingIds: readonly string[];
}

/**
 * Reads an organisation's name from a request body. A name that is not a string is a 400; a name that is blank, or longer
 * than `MAX_NAME_LENGTH` characters, is a 422. The name is stored without the spaces around it.
 */
export function describeOrganisationName(body: unknown): string | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { name } = body;
  if (typeof name !== 'string') {
    return { status: 400, error: 'name must be a string' };
  }
  const trimmed = name.trim();
  if (trimmed.length === 0 || [...trimmed].length > MAX_NAME_LENGTH) {
    return { status: 422, error: `the name must have 1 to ${MAX_NAME_LENGTH} characters, and not only spaces` };
  }
  return trimmed;
}
