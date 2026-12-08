import { CommandEvent } from '@Architecture/Domain';

/** A signed-in account subscribes the device it is on to its push notices (ADR 128): what the browser's Push API handed over. */
export class SubscribeToPushCommandEvent extends CommandEvent<{
  endpoint: string;
  keys: { p256dh: string; auth: string };
}> {}
