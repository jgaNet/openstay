import { IPassThroughCountries } from '@Contexts/Pricing/Domain/CardFee/Ports/IPassThroughCountries';
import { IPassThroughQueries } from '@Contexts/Regulations/Domain/PassThroughCountries/Ports/IPassThroughQueries';

/** Answers Pricing's IPassThroughCountries from Regulations' read model, as the list stands when a quote is given (feature 90). */
export class RegulationsPassThroughCountries implements IPassThroughCountries {
  constructor(private readonly queries: IPassThroughQueries) {}

  async isPassedOn(country: string): Promise<boolean> {
    return (await this.queries.countries()).includes(country);
  }
}
