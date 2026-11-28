import { QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { REVIEW_RULES, ReviewRulesView } from '@Contexts/Reviews/Domain/StayReview/ReviewRules';

/**
 * Anyone, signed in or not, reads the published rules a review's comment and a host's reply are held to (feature 61): the length
 * bounds and what they forbid. The rules are the domain's; the query reads no store.
 */
export class GetReviewRulesQueryHandler extends QueryHandler<null, void, IResult<ReviewRulesView>> {
  constructor() {
    super(null);
  }

  async execute() {
    return Result.ok({ ...REVIEW_RULES, forbidden: [...REVIEW_RULES.forbidden] });
  }
}
