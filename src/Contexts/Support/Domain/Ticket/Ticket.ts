import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { TicketClosedEvent, TicketMessageWrittenEvent, TicketOpenedEvent } from './TicketEvents';
import { TICKET_STATUSES, TicketMessage, TicketSnapshot, TicketStatus } from './DTOs';
import { checkSubject, checkText } from './TicketRules';

/**
 * A support ticket (request 74): its account opens it with a subject and a first message, the account and the administrators write in
 * it, and it is closed by either. Its status follows who wrote last: an administrator's message makes it `answered`, the account's makes
 * it `open`, and a message on a closed ticket reopens it. The ticket is the consistency boundary of its messages and its status; its
 * id is born here, when it is opened.
 */
export class Ticket extends AggregateRoot {
  readonly #accountId: string;
  readonly #subject: string;
  readonly #createdAt: string;
  #status: TicketStatus;
  #messages: TicketMessage[];

  private constructor(id: Id, version: number, s: Omit<TicketSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#accountId = s.accountId;
    this.#subject = s.subject;
    this.#createdAt = s.createdAt;
    this.#status = s.status;
    this.#messages = s.messages;
  }

  /**
   * Raises a ticket: its subject and first message, from its account, and the ticket is `open`. Named `raise`, not `open`, since the
   * storm checker reads `open` as a claim's factory wherever a handler calls it (ADR 77).
   */
  static raise(input: { accountId: string; subject: string; text: string; at: Date }): IResult<Ticket> {
    const subject = checkSubject(input.subject);
    if (subject.isFailure()) return Result.fail(subject.error);
    const text = checkText(input.text);
    if (text.isFailure()) return Result.fail(text.error);

    const at = input.at.toISOString();
    const ticket = new Ticket(Id.generate(), 0, {
      accountId: input.accountId,
      subject: subject.data,
      createdAt: at,
      status: 'open',
      messages: [{ authorId: input.accountId, text: text.data, at }],
    });
    ticket.record(TicketOpenedEvent.set({ ticketId: ticket._id.value, accountId: input.accountId, at }));
    return Result.ok(ticket);
  }

  /** Rebuilds a ticket from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: TicketSnapshot): Ticket {
    const { id, version, ...rest } = snapshot;
    if (!TICKET_STATUSES.includes(rest.status) || !Array.isArray(rest.messages)) {
      throw new Error(`Corrupted ticket ${id}`);
    }
    return new Ticket(new Id(id), version, rest);
  }

  /**
   * A message is written by the ticket's account or by an administrator, which the caller of the command has checked and says here as
   * `byAccount`. Its status follows the author: the account's message makes the ticket `open`, an administrator's `answered`.
   */
  write(input: { by: string; byAccount: boolean; text: string; at: Date }): IResult<string> {
    const text = checkText(input.text);
    if (text.isFailure()) return Result.fail(text.error);

    const at = input.at.toISOString();
    const ticketId = this._id.value;
    this.#status = input.byAccount ? 'open' : 'answered';
    this.#messages = [...this.#messages, { authorId: input.by, text: text.data, at }];
    this.record(
      TicketMessageWrittenEvent.set({
        ticketId,
        accountId: this.#accountId,
        authorId: input.by,
        status: this.#status,
        at,
      }),
    );
    return Result.ok(ticketId);
  }

  /** Closes the ticket. Closing a closed ticket changes nothing and records nothing. */
  close(input: { by: string; at: Date }): IResult<string> {
    const ticketId = this._id.value;
    if (this.#status === 'closed') return Result.ok(ticketId);

    this.#status = 'closed';
    this.record(
      TicketClosedEvent.set({
        ticketId,
        accountId: this.#accountId,
        by: input.by,
        at: input.at.toISOString(),
      }),
    );
    return Result.ok(ticketId);
  }

  toSnapshot(): TicketSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      accountId: this.#accountId,
      subject: this.#subject,
      status: this.#status,
      createdAt: this.#createdAt,
      messages: this.#messages,
    };
  }
}
