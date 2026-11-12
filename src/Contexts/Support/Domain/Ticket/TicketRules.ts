import { IResult, Result } from '@Architecture/Domain';

import { InvalidTicketSubject, InvalidTicketText } from './TicketExceptions';

/** A subject is 1 to 200 characters, and not only spaces. */
export function checkSubject(subject: string): IResult<string> {
  return subject.trim().length >= 1 && subject.length <= 200
    ? Result.ok(subject)
    : Result.fail(new InvalidTicketSubject(subject.length));
}

/** A text, of a ticket's first message or of a message, is 1 to 2,000 characters, and not only spaces. */
export function checkText(text: string): IResult<string> {
  return text.trim().length >= 1 && text.length <= 2000
    ? Result.ok(text)
    : Result.fail(new InvalidTicketText(text.length));
}
