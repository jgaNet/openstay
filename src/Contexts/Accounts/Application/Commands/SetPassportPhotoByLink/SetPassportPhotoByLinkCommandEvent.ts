import { CommandEvent } from '@Architecture/Domain';

/** Whoever holds the upload link of a passport's photo sets it from the bytes of a file, without signing in. */
export class SetPassportPhotoByLinkCommandEvent extends CommandEvent<{ secret: string; bytes: Uint8Array }> {}
