import { CommandEvent } from '@Architecture/Domain';

/** Asks for a room type's name and description to be written in a language, a tag (`fr`, `en-GB`). */
export class TranslateRoomTypeCommandEvent extends CommandEvent<{
  establishmentId: string;
  roomTypeId: string;
  language: string;
  name: string;
  description: string;
}> {}
