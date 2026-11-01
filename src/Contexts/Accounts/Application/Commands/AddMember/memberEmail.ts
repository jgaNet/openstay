import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

/** The email an owner names for a member: a well-formed Email, or a refusal the owner can act on. */
export function memberEmail(raw: string): IResult<Email> {
  return Email.create(raw);
}
