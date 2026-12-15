import { PromotionCodeGuesser } from '@Contexts/Booking/Domain/Quote/PromotionCodeGuesses';

/**
 * The wrong promotion codes given at a listing on a day, counted by whoever gave them (ADR 156). A miss is counted when a quote
 * or a price is refused for its code, so it must outlive the refusal: it is not part of the command's transaction, which the
 * refusal rolls back.
 */
export interface IPromotionCodeMisses {
  count(guesser: PromotionCodeGuesser): Promise<number>;
  add(guesser: PromotionCodeGuesser): Promise<void>;
}
