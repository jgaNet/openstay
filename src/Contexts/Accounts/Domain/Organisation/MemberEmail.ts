import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

/**
 * The email an owner brings a member in by, parsed as an account's email is: a refusal for one no account can have (ADR 28).
 * The owner's handler asks for it here, so that the account it finds is the one its email names.
 */
export function parseMemberEmail(raw: string): IResult<Email> {
  return Email.create(raw);
}
