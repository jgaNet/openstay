import { CommandEvent } from '@Architecture/Domain';

/** Asks for how a person attends an experience to be set: `free`, or `external` with the https address where it is booked. */
export class SetExperienceAccessCommandEvent extends CommandEvent<{
  experienceId: string;
  mode: string;
  bookingUrl?: string | null;
}> {}
