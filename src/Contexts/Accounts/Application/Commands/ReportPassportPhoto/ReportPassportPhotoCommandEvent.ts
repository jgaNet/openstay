import { CommandEvent } from '@Architecture/Domain';

/** A signed-in account reports the photo of a traveller's passport, saying why (ADR 144). */
export class ReportPassportPhotoCommandEvent extends CommandEvent<{ accountId: string; reason: string }> {}
