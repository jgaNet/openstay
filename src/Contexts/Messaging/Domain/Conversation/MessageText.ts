import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidMessageText } from './ConversationExceptions';

/** The text of a message: 1 to 2,000 characters, the text as it was written. */
export class MessageText extends ValueObject<string> {
  static readonly MAX = 2000;

  static create(raw: unknown): IResult<MessageText> {
    if (typeof raw !== 'string') return Result.fail(new InvalidMessageText(null));
    const length = [...raw].length;
    if (length < 1 || length > MessageText.MAX) return Result.fail(new InvalidMessageText(length));
    return Result.ok(new MessageText(raw));
  }

  protected equalsValue(a: string, b: string): boolean {
    return a === b;
  }
}
