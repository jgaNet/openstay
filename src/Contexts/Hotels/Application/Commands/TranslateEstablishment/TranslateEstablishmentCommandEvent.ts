import { CommandEvent } from '@Architecture/Domain';

/** Asks for an establishment's description to be written in a language, a tag (`fr`, `en-GB`). */
export class TranslateEstablishmentCommandEvent extends CommandEvent<{
  establishmentId: string;
  language: string;
  description: string;
}> {}
