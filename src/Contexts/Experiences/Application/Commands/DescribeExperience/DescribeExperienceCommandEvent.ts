import { CommandEvent } from '@Architecture/Domain';

/** Asks for what an experience says of itself to be said again: its language, its title, its description and its categories. */
export class DescribeExperienceCommandEvent extends CommandEvent<{
  experienceId: string;
  defaultLanguage: string;
  title: string;
  description: string;
  categories: string[];
}> {}
