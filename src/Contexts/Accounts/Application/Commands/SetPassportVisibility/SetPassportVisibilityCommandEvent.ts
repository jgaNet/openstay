import { CommandEvent } from '@Architecture/Domain';

/** The signed-in traveller shows or hides elements of their passport to a host: each key an element, each value whether (ADR 145). */
export class SetPassportVisibilityCommandEvent extends CommandEvent<{ shown: Record<string, boolean> }> {}
