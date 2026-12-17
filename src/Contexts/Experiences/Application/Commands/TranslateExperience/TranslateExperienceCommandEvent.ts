import { CommandEvent } from '@Architecture/Domain';

/** Asks for an experience's title and description to be written in a language other than its default one. */
export class TranslateExperienceCommandEvent extends CommandEvent<{
  experienceId: string;
  language: string;
  title: string;
  description: string;
}> {}
