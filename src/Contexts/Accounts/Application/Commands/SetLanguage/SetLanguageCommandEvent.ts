import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account sets the language it reads its notices in (feature 86). The tag is the domain's to check. */
export class SetLanguageCommandEvent extends CommandEvent<{ language: string }> {}
