import { CommandEvent } from '@Architecture/Domain';

export type SignUpPayload = { email: string; password: string; roles: string[] };

/** Someone asks for an account, with the roles they want. */
export class SignUpCommandEvent extends CommandEvent<SignUpPayload> {}
