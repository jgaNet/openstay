import { CommandEvent } from '@Architecture/Domain';

export interface PassActivityPayload {
  activityId: string;
}

/** A signed-in account passes a thing to do found in a search: their searches no longer propose it. */
export class PassActivityCommandEvent extends CommandEvent<PassActivityPayload> {}
