import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Audience } from '@Contexts/Messaging/Domain/Broadcast/Audience';
import { NotAnAdministrator } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationExceptions';
import { recipientsOf, TeamAudiencePorts } from '@Contexts/Messaging/Application/TeamAudiences';
import { digestOfBroadcast } from '@Contexts/Messaging/Domain/Broadcast/BroadcastDigest';

export type CountAudienceQuery = { kind: string; accountIds?: string[]; text?: string };

/**
 * How many accounts an audience holds now, which of the chosen ones are not open accounts, and the digest an approval of the message
 * binds: the audience and the text given (ADR 100).
 */
export interface AudienceCountView {
  recipients: number;
  unknown: string[];
  digest: string;
}

/**
 * How many accounts a message to an audience would reach if it were sent now (ADR 132), read as the message reads it; a chosen account
 * that is not open is named, as the message would refuse it. Only an administrator asks.
 */
export class CountAudienceQueryHandler extends QueryHandler<
  TeamAudiencePorts,
  CountAudienceQuery,
  IResult<AudienceCountView>
> {
  async execute(query: CountAudienceQuery, context: ExecutionContext): Promise<IResult<AudienceCountView>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.queries.accounts.isAdministrator(by.data.value))) return Result.fail(new NotAnAdministrator());

    const audience = Audience.create({ kind: query.kind, accountIds: query.accountIds });
    if (audience.isFailure()) return Result.fail(audience.error);
    const recipients = await recipientsOf(audience.data, this.queries, by.data.value);
    const unknown = audience.data.accountIds.filter(id => !recipients.includes(id));
    const digest = digestOfBroadcast({ kind: query.kind, accountIds: query.accountIds ?? [], text: query.text ?? '' });
    return Result.ok({ recipients: recipients.length, unknown, digest });
  }
}
