import { CommandEvent } from '@Architecture/Domain';

/** Asks for the subject a token of the authorization server names to be linked to the account its email names (ADR 103). The token is the proof. */
export class LinkSubjectCommandEvent extends CommandEvent<{ token: string }> {}
