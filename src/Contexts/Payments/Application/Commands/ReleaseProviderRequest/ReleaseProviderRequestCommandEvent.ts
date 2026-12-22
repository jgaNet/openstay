import { CommandEvent } from '@Architecture/Domain';

/**
 * Releases a request to the provider held with no certain answer for more than 23 hours, under its idempotency key (ADR 206): the
 * administrator saw at the provider that it did nothing, and it may be sent again. Only an administrator releases one.
 */
export class ReleaseProviderRequestCommandEvent extends CommandEvent<{ key: string }> {}
