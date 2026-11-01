import { CommandEvent } from '@Architecture/Domain';

export interface SignUpPayload {
  email: string;
  password: string;
  roles: string[];
}

/** Someone signs up with an email, a password and the roles they want. Anyone may send it. */
export class SignUpCommandEvent extends CommandEvent<SignUpPayload> {}
