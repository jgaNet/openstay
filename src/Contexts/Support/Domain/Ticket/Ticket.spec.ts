import { Ticket } from './Ticket';
import { InvalidTicketSubject, InvalidTicketText } from './TicketExceptions';

/**
 * A support ticket (request 74): raised by its account with a subject and a first message, its status follows who wrote last, and it is
 * closed once by either side.
 */
const AT = new Date('2027-03-02T10:00:00Z');
const LATER = new Date('2027-03-02T11:00:00Z');

const raised = () => {
  const ticket = Ticket.raise({ accountId: 'account-1', subject: 'My payout', text: 'Where is it?', at: AT }).data!;
  ticket.pullDomainEvents();
  return ticket;
};

describe('Ticket: raising', () => {
  it('opens with its subject and first message, from its account, and records TicketOpened', () => {
    const result = Ticket.raise({ accountId: 'account-1', subject: 'My payout', text: 'Where is it?', at: AT });
    expect(result.isSuccess()).toBe(true);
    const ticket = result.data!;
    expect(ticket.toSnapshot()).toMatchObject({
      accountId: 'account-1',
      subject: 'My payout',
      status: 'open',
      createdAt: AT.toISOString(),
      messages: [{ authorId: 'account-1', text: 'Where is it?', at: AT.toISOString() }],
      version: 0,
    });
    expect(ticket.pullDomainEvents().map(event => event.name)).toEqual(['TicketOpenedEvent']);
  });

  it('refuses a subject that is empty, only spaces or over 200 characters', () => {
    for (const subject of ['', '   ', 'x'.repeat(201)]) {
      const result = Ticket.raise({ accountId: 'a', subject, text: 'Hello', at: AT });
      expect(result.isFailure() && result.error).toBeInstanceOf(InvalidTicketSubject);
    }
    expect(Ticket.raise({ accountId: 'a', subject: 'x'.repeat(200), text: 'Hello', at: AT }).isSuccess()).toBe(true);
  });

  it('refuses a first message that is empty, only spaces or over 2,000 characters', () => {
    for (const text of ['', '  ', 'x'.repeat(2001)]) {
      const result = Ticket.raise({ accountId: 'a', subject: 'Help', text, at: AT });
      expect(result.isFailure() && result.error).toBeInstanceOf(InvalidTicketText);
    }
  });
});

describe('Ticket: writing', () => {
  it('is answered by an administrator’s message and open again by the account’s', () => {
    const ticket = raised();
    expect(ticket.write({ by: 'admin-1', byAccount: false, text: 'It left today', at: LATER }).isSuccess()).toBe(true);
    expect(ticket.toSnapshot().status).toBe('answered');
    ticket.write({ by: 'account-1', byAccount: true, text: 'Thanks', at: LATER });
    expect(ticket.toSnapshot().status).toBe('open');
    expect(ticket.toSnapshot().messages.map(message => message.authorId)).toEqual([
      'account-1',
      'admin-1',
      'account-1',
    ]);
    expect(ticket.pullDomainEvents().map(event => event.name)).toEqual([
      'TicketMessageWrittenEvent',
      'TicketMessageWrittenEvent',
    ]);
  });

  it('reopens a closed ticket', () => {
    const ticket = raised();
    ticket.close({ by: 'account-1', at: LATER });
    ticket.write({ by: 'account-1', byAccount: true, text: 'One more thing', at: LATER });
    expect(ticket.toSnapshot().status).toBe('open');
  });

  it('refuses an empty message and changes nothing', () => {
    const ticket = raised();
    const result = ticket.write({ by: 'admin-1', byAccount: false, text: ' ', at: LATER });
    expect(result.isFailure() && result.error).toBeInstanceOf(InvalidTicketText);
    expect(ticket.toSnapshot().status).toBe('open');
    expect(ticket.toSnapshot().messages).toHaveLength(1);
    expect(ticket.pullDomainEvents()).toEqual([]);
  });
});

describe('Ticket: closing', () => {
  it('is closed once: closing a closed ticket records nothing', () => {
    const ticket = raised();
    expect(ticket.close({ by: 'admin-1', at: LATER }).data).toBe(ticket._id.value);
    expect(ticket.toSnapshot().status).toBe('closed');
    expect(ticket.close({ by: 'admin-1', at: LATER }).isSuccess()).toBe(true);
    expect(ticket.pullDomainEvents().map(event => event.name)).toEqual(['TicketClosedEvent']);
  });
});

describe('Ticket: from storage', () => {
  it('is rebuilt as it was kept, recording nothing', () => {
    const snapshot = raised().toSnapshot();
    const rebuilt = Ticket.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('throws on a status it does not know', () => {
    const snapshot = { ...raised().toSnapshot(), status: 'lost' as never };
    expect(() => Ticket.fromSnapshot(snapshot)).toThrow('Corrupted ticket');
  });
});
