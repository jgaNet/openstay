import { DomainEvent } from '@Architecture/Domain';

/** A host said whether a channel collects the tourist tax for them (the outside-stays storm); recorded only when it changed. */
export class ChannelTouristTaxSetEvent extends DomainEvent<{ hostId: string; channel: string; collects: boolean }> {}
