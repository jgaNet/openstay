import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { IListingSettingNames } from '@Contexts/Accounts/Application/Ports/IListingSettingNames';
import { passportOf } from '@Contexts/Accounts/Application/Passports';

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

    const passport = await passportOf(this.passports, by.data.value);
    const set = passport.setPreferences(payload, await this.settings.names());
    if (set.isFailure()) return set;

    const saved = await this.passports.save(passport);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(passport, context);
    return Result.ok();
  }
}
