import { IResult } from '@Architecture/Domain';

import { CardCheck } from '@Contexts/Payments/Domain/CardCheck/CardCheck';

/**
 * The travellers' card checks as aggregates, loaded and saved whole. `findByAccount` answers the one fact the rule of one check per
 * account needs, and finds the check a provider's webhook names by its reference; `findByProviderId` finds it by the provider's own id.
 */
export interface ICardCheckRepository {
  findByAccount(accountId: string): Promise<CardCheck | null>;
  findByProviderId(providerId: string): Promise<CardCheck | null>;
  save(check: CardCheck): Promise<IResult<undefined>>;
}
