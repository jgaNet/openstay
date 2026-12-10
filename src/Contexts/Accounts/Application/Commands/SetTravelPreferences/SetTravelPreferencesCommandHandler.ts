import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { TravellerPassport } from '@Contexts/Accounts/Domain/Passport/TravellerPassport';
import { IListingSettingNames } from '@Contexts/Accounts/Application/Ports/IListingSettingNames';

import { SetTravelPreferencesCommandEvent } from './SetTravelPreferencesCommandEvent';

/**
 * The signed-in traveller sets their travel preferences (ADR 144): the party, a pet, the settings they look for — named in the list
 * Listings has now — and the currency prices are shown in. Private: they prefill a search and a booking, and decide nothing.
 */
export class SetTravelPreferencesCommandHandler extends CommandHandler<SetTravelPreferencesCommandEvent> {
  constructor(
    private readonly passports: IPassportRepository,
    private readonly settings: IListingSettingNames,
  ) {
    super();
  }

  async execute({ payload }: SetTravelPreferencesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    // A passport is opened by its traveller's first change (ADR 144).
    const passport =
      (await this.passports.findByAccount(by.data.value)) ?? TravellerPassport.openFor(new Id(by.data.value));
    const set = passport.setPreferences(payload, await this.settings.names());
    if (set.isFailure()) return set;

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(passport, context);
    return Result.ok();
  }
}
