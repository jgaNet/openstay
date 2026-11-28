import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the countries where a card fee may be passed on to the traveller to be set (feature 90). Only an administrator sets it;
 * setting it replaces the list.
 */
export class SetFeePassThroughCommandEvent extends CommandEvent<{ countries: string[] }> {}
