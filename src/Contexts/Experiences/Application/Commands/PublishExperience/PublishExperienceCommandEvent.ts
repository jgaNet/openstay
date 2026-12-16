import { CommandEvent } from '@Architecture/Domain';

/** Asks for a draft experience to be published: anyone reads it and finds it near its place. */
export class PublishExperienceCommandEvent extends CommandEvent<{ experienceId: string }> {}
