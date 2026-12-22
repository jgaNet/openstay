import { IResult } from '@Architecture/Domain';

import { ProviderRequest } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequest';

/** The requests to the provider as the journal keeps them (ADR 206), loaded by their key and saved at the version read. */
export interface IProviderRequestRepository {
  findByKey(key: string): Promise<ProviderRequest | null>;
  save(request: ProviderRequest): Promise<IResult<undefined>>;
}
