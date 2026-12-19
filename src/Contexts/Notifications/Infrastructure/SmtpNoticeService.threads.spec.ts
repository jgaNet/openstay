import { INotificationSubjects } from '@Contexts/Notifications/Application/Ports/INotificationSubjects';

import { OutgoingEmail, SmtpNoticeService } from './SmtpNoticeService';

const SITE = 'https://akoste.test/';
const FROM = 'Akoste <akoste@exostic.test>';

const subjects: INotificationSubjects = {
  ofBooking: async (bookingId, readerId, language) =>
    bookingId === 'bk-1'
      ? {
          listing: { id: 'l1', title: language === 'fr' ? 'Maison au Gué-d’Alléré' : 'House at Le Gué', photo: null },
          person: {
            name: readerId === 'host-1' ? 'Marie D.' : 'Jo',
            role: readerId === 'host-1' ? 'traveller' : 'host',
          },
          stay: { checkIn: '2027-01-14', checkOut: '2027-01-15' },
        }
      : null,
  ofListing: async () => null,
  ofConversation: async (conversationId, readerId) => {
    if (conversationId === 'c-1')
      return {
        listing: { id: 'l1', title: 'Maison au Gué-d’Alléré', photo: null },
        name: readerId === 'host-1' ? 'Marie D.' : 'Jo',
        team: false,
      };
    if (conversationId === 'team-1')
      return { listing: null, name: readerId === 'admin-1' ? 'Marie D.' : null, team: true };
    return null;
  },
};

function serviceWith(withSubjects = true) {
  const sent: OutgoingEmail[] = [];
  const service = new SmtpNoticeService(
    async email => void sent.push(email),
    {
      addressOf: async (accountId: string) =>
        ({ 'host-1': 'host@example.com', 'traveller-1': 'me@example.com', 'admin-1': 'admin@example.com' })[
          accountId
        ] ?? null,
    },
    FROM,
    SITE,
    undefined,
    withSubjects ? subjects : undefined,
  );
  return { service, sent };
}

describe('SmtpNoticeService: one thread per booking and per conversation (ADR 169)', () => {
  it('names every email about a booking by its stay, follows its root, and leads the preview with what happened', async () => {
    const { service, sent } = serviceWith();
    await service.send({
      id: 'n-1',
      kind: 'host-booking-cancelled',
      hostId: 'host-1',
      bookingId: 'bk-1',
      by: 'traveller',
      checkIn: '2027-01-14',
      checkOut: '2027-01-15',
      lang: 'fr',
    });
    await service.send({ id: 'n-2', kind: 'booking-lapsed', hostId: 'host-1', bookingId: 'bk-1', lang: 'fr' });

    // One subject for both, so that Gmail keeps them together; one root, so that Apple Mail, Outlook and Thunderbird do.
    expect(sent.map(email => email.subject)).toEqual([
      'Maison au Gué-d’Alléré · 14/01/2027\u2009–\u200915/01/2027',
      'Maison au Gué-d’Alléré · 14/01/2027\u2009–\u200915/01/2027',
    ]);
    expect(sent.map(email => [email.messageId, email.inReplyTo, email.references])).toEqual([
      ['<n-1@exostic.test>', '<booking-bk-1@exostic.test>', '<booking-bk-1@exostic.test>'],
      ['<n-2@exostic.test>', '<booking-bk-1@exostic.test>', '<booking-bk-1@exostic.test>'],
    ]);
    // What happened leads the preview (the hidden first line of the HTML, the first line of the text) and stays the heading.
    const preview = sent[0].html.match(/<div style="display:none;[^"]*">([^<]*)<\/div>/)![1];
    expect(preview).toMatch(
      /^Un voyageur a annulé son séjour — Le voyageur a annulé son séjour du 14 janvier au 15 janvier/,
    );
    expect(sent[0].text.split('\n')[0]).toBe(preview.replace(/&#39;/g, "'"));
    expect(sent[0].html).toMatch(/<h1[^>]*>Un voyageur a annulé son séjour<\/h1>/);
    expect(sent[1].text.split('\n')[0]).toMatch(/^Réservation caduque/);
  });

  it('names a stay in English for an English reader', async () => {
    const { service, sent } = serviceWith();
    await service.send({
      id: 'n-3',
      kind: 'booking-cancelled',
      accountId: 'traveller-1',
      bookingId: 'bk-1',
      by: 'host',
      checkIn: '2027-01-14',
      checkOut: '2027-01-15',
      lang: 'en',
    });
    expect(sent[0].subject).toMatch(/^House at Le Gué · 14\s–\s15 Jan 2027$/);
    expect(sent[0].references).toBe('<booking-bk-1@exostic.test>');
  });

  it('names a conversation by its other side and its listing, and the team’s by the team, who wrote leading the preview', async () => {
    const { service, sent } = serviceWith();
    await service.send({ id: 'm-1', kind: 'message', accountId: 'host-1', conversationId: 'c-1', lang: 'fr' });
    await service.send({ id: 'm-2', kind: 'message', accountId: 'traveller-1', conversationId: 'team-1', lang: 'fr' });
    await service.send({ id: 'm-3', kind: 'team-message', accountId: 'admin-1', conversationId: 'team-1', lang: 'en' });

    expect(sent.map(email => email.subject)).toEqual([
      'Marie D. · Maison au Gué-d’Alléré',
      'Équipe Akoste',
      'Akoste team · Marie D.',
    ]);
    expect(sent.map(email => email.references)).toEqual([
      '<conversation-c-1@exostic.test>',
      '<conversation-team-1@exostic.test>',
      '<conversation-team-1@exostic.test>',
    ]);
    expect(sent[0].text.split('\n')[0]).toBe('Marie D. vous a écrit.');
    expect(sent[2].text.split('\n')[0]).toBe('Marie D. wrote to the Akoste team.');
    expect(sent[1].text.split('\n')[0]).toMatch(/^Nouveau message sur Akoste — /);
  });

  it('keeps the subject of what happened when nothing names the thread, and the thread’s root all the same', async () => {
    const { service, sent } = serviceWith(false);
    await service.send({ id: 'n-4', kind: 'booking-lapsed', hostId: 'host-1', bookingId: 'bk-9', lang: 'fr' });
    expect(sent[0].subject).toMatch(/^Réservation caduque/);
    expect(sent[0].references).toBe('<booking-bk-9@exostic.test>');
    // A notice about the account itself is in no thread.
    await service.send({
      id: 'n-5',
      kind: 'password-changed',
      accountId: 'traveller-1',
      at: '2027-01-10T10:00:00Z',
      lang: 'fr',
    });
    expect(sent[1].references).toBeUndefined();
  });
});
