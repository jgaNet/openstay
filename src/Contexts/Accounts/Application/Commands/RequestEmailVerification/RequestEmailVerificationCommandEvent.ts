import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account asks for a code to verify its email: a notice carries it to the address (request 76). */
export class RequestEmailVerificationCommandEvent extends CommandEvent<Record<string, never>> {}
