import { CommandEvent } from '@Architecture/Domain';

/** A signed-in account turns off the push notices of one of its devices (ADR 128). */
export class UnsubscribeFromPushCommandEvent extends CommandEvent<{ subscriptionId: string }> {}
