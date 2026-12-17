import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the best times to visit an experience to be said again: for the whole year or for given months, ranges of the hours of the
 * day, each with the crowd its organiser expects. None clears them.
 */
export class SetBestTimesCommandEvent extends CommandEvent<{
  experienceId: string;
  times: { months?: number[] | null; from: string; to: string; crowd: string }[];
}> {}
