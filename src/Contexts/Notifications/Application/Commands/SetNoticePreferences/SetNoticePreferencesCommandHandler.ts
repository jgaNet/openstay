import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { INoticePreferencesRepository } from '@Contexts/Notifications/Domain/Preferences/Ports/INoticePreferencesRepository';

import { SetNoticePreferencesCommandEvent } from './SetNoticePreferencesCommandEvent';

/**
 * A signed-in account changes its own notice preferences: the kinds it names take their values, the others keep theirs. A change
 * that names an unknown kind, gives a value that is not a boolean, or turns off an always-on kind is refused, and changes nothing.
 */
export class SetNoticePreferencesCommandHandler extends CommandHandler<SetNoticePreferencesCommandEvent> {
  constructor(private readonly preferences: INoticePreferencesRepository) {
    super();
  }

  async execute({ payload }: SetNoticePreferencesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Notifications');
    if (by.isFailure()) return by;

    const accountId = by.data.value;
    const preferences = (await this.preferences.findByAccount(accountId)) ?? NoticePreferences.defaultsFor(accountId);
    const changed = preferences.set(payload.changes);
    if (changed.isFailure()) return changed;

    const saved = await this.preferences.save(preferences);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(preferences, context);
    return Result.ok();
  }
}
