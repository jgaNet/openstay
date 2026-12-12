import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a page under `name`: the caller's own, or, with `organisationId`, the page of an organisation its caller owns or manages
 * (the direct-channel storm). The name is the string the body sent: whether it is one is the domain's to say.
 */
export class OpenHostPageCommandEvent extends CommandEvent<{ name: string; organisationId?: string }> {}
