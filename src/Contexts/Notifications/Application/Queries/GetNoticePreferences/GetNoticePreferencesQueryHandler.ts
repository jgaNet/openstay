import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { DEFAULT_NOTICE_VALUES } from '@Contexts/Notifications/Domain/Preferences/DTOs';
import { INoticePreferenceQueries } from '@Contexts/Notifications/Domain/Preferences/Ports/INoticePreferenceQueries';
import { noticePreferencesView, NoticePreferencesView } from '@Contexts/Notifications/Domain/Preferences/ReadModels';

export type GetNoticePreferencesQuery = Record<string, never>;

/** The signed-in account's notice preferences: every kind with its value. An account that has changed none has the defaults. */
export class GetNoticePreferencesQueryHandler extends QueryHandler<
  INoticePreferenceQueries,
  GetNoticePreferencesQuery,
  IResult<NoticePreferencesView>
> {
  async execute(_: GetNoticePreferencesQuery, context: ExecutionContext): Promise<IResult<NoticePreferencesView>> {
    const by = requireSignedIn(context, 'Notifications');
    if (by.isFailure()) return Result.fail(by.error);

    const stored = await this.queries.findByAccount(by.data.value);
    return Result.ok(stored ?? noticePreferencesView(DEFAULT_NOTICE_VALUES));
  }
}
