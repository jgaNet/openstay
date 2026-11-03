import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidPromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';

/**
 * The text of a promotion code: 4 to 20 letters and digits, case-insensitive. It is kept in capitals, so two codes that differ only
 * by case are the same code on a listing.
 */
export class PromotionCodeText extends ValueObject<{ text: string }> {
  static readonly PATTERN = /^[A-Z0-9]{4,20}$/;

  static create(raw: string): IResult<PromotionCodeText> {
    const text = typeof raw === 'string' ? raw.toUpperCase() : '';
    if (!PromotionCodeText.PATTERN.test(text)) return Result.fail(new InvalidPromotionCode());
    return Result.ok(new PromotionCodeText({ text }));
  }

  /** Rebuilds the text from storage: throws on corrupted data. */
  static fromSnapshot(text: string): PromotionCodeText {
    const parsed = PromotionCodeText.create(text);
    if (parsed.isFailure()) throw new Error('The stored promotion code is corrupted');
    return parsed.data;
  }

  private constructor(fields: { text: string }) {
    super(fields);
  }

  get details(): string {
    return this.value.text;
  }

  protected equalsValue(a: { text: string }, b: { text: string }): boolean {
    return a.text === b.text;
  }
}
