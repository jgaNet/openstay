import { IResult } from '@Architecture/Domain';

import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';

/**
 * The holds as the write side needs them: whole aggregates, loaded at the version they were stored at and saved over it (ADR 8).
 * The port also answers the facts a hold's rule needs about the collection: how many holds a traveller has still running, which
 * is the limit of three (ADR 24), and which of them are running, so that the quote and the booking know the nights they own.
 */
export interface IHolds {
  /** The hold with this id, or null when none has it. */
  load(id: string): Promise<Hold | null>;

  /** Stores a new hold, or saves a hold over the version it was read at; refused as a concurrency conflict otherwise. */
  save(hold: Hold): Promise<IResult<unknown>>;

  /** The holds a traveller has still running at `at`: running, and their time not yet passed. */
  findRunning(travellerId: string, at: string): Promise<Hold[]>;

  /** How many holds a traveller has still running at `at`. */
  countRunningOf(travellerId: string, at: string): Promise<number>;
}
