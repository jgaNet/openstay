import { IResult, Result } from '@Architecture/Domain';

import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { NoticeWindow } from '@Contexts/Notifications/Domain/MessageNotice/NoticeWindow';
import { INoticeWindowRepository } from '@Contexts/Notifications/Domain/MessageNotice/Ports/INoticeWindowRepository';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { INoticePreferencesRepository } from '@Contexts/Notifications/Domain/Preferences/Ports/INoticePreferencesRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A message as Notifications reads it: its id, its conversation, who wrote it and the two parties of the conversation. */
export interface SentMessage {
  messageId: string;
  conversationId: string;
  senderId: string;
  travellerId: string;
  hostId: string;
}

/**
 * The rule of the notices of new messages (docs/adr/0057-a-sent-message-is-announced-to-notifications-which-owes-the-notices.md):
 * a new message tells the other side of its conversation, at most once per window. The traveller is told when the host or a
 * manager writes; the host is told when the traveller writes; the sender is never told, and nobody else is. Whether the
 * window is open is a fact about the account's windows, so it is a domain service over them.
 *
 * An account that has turned message notices off is owed none, and its window is not opened either: a notice not sent counts
 * for nothing, so turning them on again sends only the notices that arise afterwards (request 75).
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the message owes nothing.
 */
export class MessageNoticeOwing {
  constructor(
    private readonly windows: INoticeWindowRepository,
    private readonly notices: INoticeRepository,
    private readonly preferences: INoticePreferencesRepository,
    private readonly languages: IRecipientLanguages,
    private readonly windowSeconds: number,
  ) {}

  async owe(message: SentMessage, at: Date): Promise<IResult<Notice | null>> {
    const told = otherSide(message);
    if (told === null) return Result.ok(null);
    return this.oweTo(told, message, at);
  }

  /**
   * The notice of a new message owed to `told`, the account a message is for, at most once per window of its conversation: a message
   * of the Akoste team to an account is one (ADR 133), told as any new message is; a message an account writes to the team is owed to
   * each administrator as a `team-message` (ADR 153), under the same preference and the same window, each administrator's own.
   */
  async oweTo(
    told: string,
    message: { messageId: string; conversationId: string },
    at: Date,
    kind: 'message' | 'team-message' = 'message',
  ): Promise<IResult<Notice | null>> {
    const preferences = (await this.preferences.findByAccount(told)) ?? NoticePreferences.defaultsFor(told);
    if (!preferences.allows('message')) return Result.ok(null);

    const window =
      (await this.windows.findFor(told, message.conversationId)) ?? NoticeWindow.open(told, message.conversationId);
    const owed = window.admit(message.messageId, this.windowSeconds, at);
    // The window is saved first: it is the write two messages at once compete for, and a conflict there owes nothing.
    const windowSaved = await this.windows.save(window);
    if (windowSaved.isFailure()) return windowSaved;
    if (!owed) return Result.ok(null);

    const lang = await this.languages.languageOf(told);
    const notice = Notice.create({ kind, accountId: told, conversationId: message.conversationId, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}

/** Who is told of a message: the other side of the conversation, or null when that would be the sender. */
function otherSide(message: SentMessage): string | null {
  const told = message.senderId === message.travellerId ? message.hostId : message.travellerId;
  return told === message.senderId ? null : told;
}
