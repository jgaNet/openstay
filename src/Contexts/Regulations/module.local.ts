import { Clock } from '@SharedKernel/Application/Clock';
import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { SetCityRegistrationCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityRegistration/SetCityRegistrationCommandEvent';
import { SetCityRegistrationCommandHandler } from '@Contexts/Regulations/Application/Commands/SetCityRegistration/SetCityRegistrationCommandHandler';
import { CityRegistrationSetHandler } from '@Contexts/Regulations/Application/Events/CityRegistrationSetHandler';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';
import { GetCityRegistrationQueryHandler } from '@Contexts/Regulations/Application/Queries/GetCityRegistration/GetCityRegistrationQueryHandler';
import {
  CityRegistrationSetEvent,
  CityTouristTaxSetEvent,
} from '@Contexts/Regulations/Domain/CityRules/CityRulesEvents';
import { SetCityTouristTaxCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityTouristTax/SetCityTouristTaxCommandEvent';
import { SetCityTouristTaxCommandHandler } from '@Contexts/Regulations/Application/Commands/SetCityTouristTax/SetCityTouristTaxCommandHandler';
import { CityTouristTaxSetHandler } from '@Contexts/Regulations/Application/Events/CityTouristTaxSetHandler';
import { SetFeePassThroughCommandEvent } from '@Contexts/Regulations/Application/Commands/SetFeePassThrough/SetFeePassThroughCommandEvent';
import { SetFeePassThroughCommandHandler } from '@Contexts/Regulations/Application/Commands/SetFeePassThrough/SetFeePassThroughCommandHandler';
import { PassThroughCountriesSetHandler } from '@Contexts/Regulations/Application/Events/PassThroughCountriesSetHandler';
import { GetFeePassThroughQueryHandler } from '@Contexts/Regulations/Application/Queries/GetFeePassThrough/GetFeePassThroughQueryHandler';
import { GetCityTouristTaxesQueryHandler } from '@Contexts/Regulations/Application/Queries/GetCityTouristTaxes/GetCityTouristTaxesQueryHandler';
import { PassThroughCountriesSetEvent } from '@Contexts/Regulations/Domain/PassThroughCountries/PassThroughCountriesEvents';
import { PostgresPassThroughCountries } from '@Contexts/Regulations/Infrastructure/PostgresPassThroughCountries';
import { PostgresPassThroughQueries } from '@Contexts/Regulations/Infrastructure/PostgresPassThroughQueries';
import { PostgresCityRuleQueries } from '@Contexts/Regulations/Infrastructure/PostgresCityRuleQueries';
import { PostgresCityRules } from '@Contexts/Regulations/Infrastructure/PostgresCityRules';
import { SetCityNightCapCommandEvent } from '@Contexts/Regulations/Application/Commands/SetCityNightCap/SetCityNightCapCommandEvent';
import { SetCityNightCapCommandHandler } from '@Contexts/Regulations/Application/Commands/SetCityNightCap/SetCityNightCapCommandHandler';
import { CityNightCapSetHandler } from '@Contexts/Regulations/Application/Events/CityNightCapSetHandler';
import { GetCityNightCapQueryHandler } from '@Contexts/Regulations/Application/Queries/GetCityNightCap/GetCityNightCapQueryHandler';
import { CityNightCapSetEvent } from '@Contexts/Regulations/Domain/CityRules/CityRulesEvents';

/**
 * The Regulations context, wired to the database (feature 79, ADR 81): the rule each city sets for the registration number of the places
 * let in it. `administrators` answers, from Accounts, who may set a rule; `clock` says when a rule is set. Setting a rule records
 * CityRegistrationSet, and the policy on it says the decision to the audit log (Backoffice). The read side is returned for the other
 * contexts that ask for a rule (Listings, through its port `CityRegistrations`). An administrator also sets the countries where a card fee
 * may be passed on (feature 90, ADR 89); Pricing reads them through its port `IPassThroughCountries`. A city's tourist tax is set by an
 * administrator too (feature 91, ADR 90), from the day it starts (feature 92, ADR 91): Pricing and Listings read the rules through their ports
 * `ICityTouristTaxes`, and an administrator reads a city's rules.
 */
export function regulationsWiring(database: PostgresDatabase, administrators: IAdministrators, clock: Clock) {
  const rules = new PostgresCityRules(database);
  const queries = new PostgresCityRuleQueries(database);
  const passThroughQueries = new PostgresPassThroughQueries(database);

  const module = new Module({
    name: 'Regulations',
    commands: [
      {
        event: SetCityRegistrationCommandEvent,
        handlers: [new SetCityRegistrationCommandHandler(rules, administrators, clock)],
      },
      {
        event: SetFeePassThroughCommandEvent,
        handlers: [
          new SetFeePassThroughCommandHandler(new PostgresPassThroughCountries(database), administrators, clock),
        ],
      },
      {
        event: SetCityTouristTaxCommandEvent,
        handlers: [new SetCityTouristTaxCommandHandler(rules, administrators, clock)],
      },
      {
        event: SetCityNightCapCommandEvent,
        handlers: [new SetCityNightCapCommandHandler(rules, administrators, clock)],
      },
    ],
    queries: [
      new GetCityRegistrationQueryHandler(queries),
      new GetFeePassThroughQueryHandler(passThroughQueries, administrators),
      new GetCityTouristTaxesQueryHandler(queries, administrators),
      new GetCityNightCapQueryHandler(queries, administrators),
    ],
    domainEvents: [
      { event: CityRegistrationSetEvent, handlers: [new CityRegistrationSetHandler()] },
      { event: PassThroughCountriesSetEvent, handlers: [new PassThroughCountriesSetHandler()] },
      { event: CityTouristTaxSetEvent, handlers: [new CityTouristTaxSetHandler()] },
      { event: CityNightCapSetEvent, handlers: [new CityNightCapSetHandler()] },
    ],
  });

  return { module, queries, passThroughQueries };
}
