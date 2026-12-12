import { CommandEvent } from '@Architecture/Domain';

/** Asks for this: Resumes a paused connection: what the channel manager sends is applied again. */
export class ResumeConnectionCommandEvent extends CommandEvent<{ connectionId: string }> {}
