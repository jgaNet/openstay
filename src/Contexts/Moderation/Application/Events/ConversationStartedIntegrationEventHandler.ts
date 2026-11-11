import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ConversationStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { AccountWatch } from '@Contexts/Moderation/Domain/AccountWatch/AccountWatch';
import { IAccountWatchRepository } from '@Contexts/Moderation/Domain/AccountWatch/Ports/IAccountWatchRepository';

/** How many times the reaction re-reads the watch when another writer saved it first (ADR 53). */
const CONFLICT_ATTEMPTS = 3;

/**
 * The anti-corruption reaction to Messaging's started conversation (feature 68, ADR 71): its first message, the listing's host and the
 * time it was sent are kept on the traveller's watch, and may flag the account. A message in a conversation that exists already is not
 * told here, so it never counts. A conflict re-reads the watch and re-decides, up to three attempts.
 */
export class ConversationStartedIntegrationEventHandler extends EventHandler<ConversationStartedIntegrationEvent> {
  constructor(private readonly watches: IAccountWatchRepository) {
    super();
  }

  async execute(event: ConversationStartedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    for (let attempt = 1; ; attempt++) {
      const watch = (await this.watches.findByAccount(p.travellerId)) ?? AccountWatch.watch(p.travellerId);
      const noted = watch.noteConversation({
        conversationId: p.conversationId,
        hostId: p.hostId,
        text: p.text,
        at: new Date(p.startedAt),
      });
      if (noted.isFailure()) return noted;

      const saved = await this.watches.save(watch);
      if (saved.isFailure()) {
        if (saved.error.type === 'ConcurrencyConflict' && attempt < CONFLICT_ATTEMPTS) continue;
        return saved;
      }
      publishDomainEvents(watch, context);
      return Result.ok();
    }
  }
}
