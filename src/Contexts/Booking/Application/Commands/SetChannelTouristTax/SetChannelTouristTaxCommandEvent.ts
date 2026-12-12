import { CommandEvent } from '@Architecture/Domain';

/** Asks for the caller's word on whether a channel collects the tourist tax for them to be kept (the outside-stays storm). */
export class SetChannelTouristTaxCommandEvent extends CommandEvent<{ channel: string; collects: boolean }> {}
