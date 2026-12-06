import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';

import { noticeEmail } from './NoticeEmails';
import { OutgoingEmail, SmtpNoticeService } from './SmtpNoticeService';

const SITE = 'https://openstay.test/';
const FROM = 'OpenStay <openstay@exostic.test>';

function serviceWith(addresses: Record<string, string>, fails = false) {
  const sent: OutgoingEmail[] = [];
  const service = new SmtpNoticeService(
    async email => {
      if (fails) throw new Error('421 try again later');
      sent.push(email);
    },
    { addressOf: async (accountId: string) => addresses[accountId] ?? null },
    FROM,
    SITE,
  );
  return { service, sent };
}

const verification: NoticeToSend = {
  id: 'req-1',
  kind: 'email-verification',
  accountId: 'acc-1',
  email: 'new@example.com',
  code: '424242',
  lang: 'fr',
};

describe('SmtpNoticeService', () => {
  it("sends a verification code to the address to verify, not the account's current one, under the notice's id", async () => {
    const { service, sent } = serviceWith({ 'acc-1': 'old@example.com' });

    expect(await service.send(verification)).toBe(true);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: FROM,
      to: 'new@example.com',
      subject: 'Votre code OpenStay : 424242',
      messageId: '<req-1@exostic.test>',
    });
    expect(sent[0].text).toContain('    424242');
  });

  it("sends a host's notice to the host's address as Accounts knows it", async () => {
    const { service, sent } = serviceWith({ 'host-1': 'host@example.com' });

    const accepted = await service.send({
      id: 'n-2',
      kind: 'booking-requested',
      hostId: 'host-1',
      bookingId: 'bk-1',
      lang: 'en',
    });

    expect(accepted).toBe(true);
    expect(sent[0]).toMatchObject({ to: 'host@example.com', subject: 'A booking request is waiting for you' });
    // The request's own page, where its host accepts or declines it.
    expect(sent[0].text).toContain('https://openstay.test/en/request/#bk-1');
  });

  it('is not accepted when the SMTP server refuses, so that the notice is offered again', async () => {
    const { service } = serviceWith({}, true);
    expect(await service.send(verification)).toBe(false);
  });

  it('accepts, sending nothing, a notice for an account with no address: it has nothing to receive', async () => {
    const { service, sent } = serviceWith({});

    const accepted = await service.send({
      id: 'n-3',
      kind: 'message',
      accountId: 'closed',
      conversationId: 'c',
      lang: 'en',
    });

    expect(accepted).toBe(true);
    expect(sent).toHaveLength(0);
  });
});

describe('noticeEmail', () => {
  const kinds: NoticeToSend[] = [
    verification,
    { id: 'a', kind: 'booking-confirmed', hostId: 'h', bookingId: 'b', lang: 'fr' },
    { id: 'b', kind: 'booking-requested', hostId: 'h', bookingId: 'b', lang: 'fr' },
    { id: 'c', kind: 'booking-cancelled', accountId: 'a', bookingId: 'b', lang: 'fr' },
    { id: 'd', kind: 'message', accountId: 'a', conversationId: 'c', lang: 'fr' },
    {
      id: 'e',
      kind: 'calendar-conflict',
      hostId: 'h',
      bookingId: 'b',
      listingId: 'l',
      url: 'https://cal.example/x.ics',
      uid: 'u',
      from: '2027-06-02',
      to: '2027-06-04',
      lang: 'fr',
    },
    { id: 'f', kind: 'booking-accepted', accountId: 'a', bookingId: 'b', lang: 'fr' },
    { id: 'g', kind: 'booking-declined', accountId: 'a', bookingId: 'b', lang: 'fr' },
    { id: 'h', kind: 'booking-expired', accountId: 'a', bookingId: 'b', lang: 'fr' },
  ];

  it('writes every kind in French and in English, each with a subject and a signed text', () => {
    for (const notice of kinds) {
      for (const lang of ['fr', 'en']) {
        const email = noticeEmail({ ...notice, lang }, SITE);
        expect(email.subject.length).toBeGreaterThan(5);
        expect(email.text).toContain('OpenStay');
      }
    }
  });

  it('links French to the root of the site and English under /en, and any other language reads English', () => {
    const fr = noticeEmail({ id: 'c', kind: 'booking-cancelled', accountId: 'a', bookingId: 'b', lang: 'fr-FR' }, SITE);
    const de = noticeEmail({ id: 'c', kind: 'booking-cancelled', accountId: 'a', bookingId: 'b', lang: 'de' }, SITE);
    expect(fr.text).toContain('https://openstay.test/bookings/');
    expect(fr.subject).toBe('Votre séjour a été annulé');
    expect(de.text).toContain('https://openstay.test/en/bookings/');
  });

  it('tells the traveller their request was accepted, and links the booking where they pay it (ADR 120)', () => {
    const fr = noticeEmail({ id: 'f', kind: 'booking-accepted', accountId: 'a', bookingId: 'bk-1', lang: 'fr' }, SITE);
    const en = noticeEmail({ id: 'f', kind: 'booking-accepted', accountId: 'a', bookingId: 'bk-1', lang: 'en' }, SITE);
    expect(fr.subject).toBe('Votre demande de réservation est acceptée');
    expect(fr.text).toContain('https://openstay.test/bookings/#bk-1');
    expect(en.subject).toBe('Your booking request was accepted');
    expect(en.text).toContain('https://openstay.test/en/bookings/#bk-1');
  });

  it('tells the traveller a request declined or expired, and sends them looking elsewhere (ADR 120)', () => {
    const declined = noticeEmail(
      { id: 'g', kind: 'booking-declined', accountId: 'a', bookingId: 'bk-1', lang: 'fr' },
      SITE,
    );
    const expired = noticeEmail(
      { id: 'h', kind: 'booking-expired', accountId: 'a', bookingId: 'bk-1', lang: 'en' },
      SITE,
    );
    expect(declined.subject).toBe("Votre demande de réservation n'a pas été acceptée");
    expect(declined.text).toContain("Vous n'avez rien payé");
    expect(declined.text).toContain('https://openstay.test/\n');
    expect(expired.subject).toBe('Your booking request expired');
    expect(expired.text).toContain('https://openstay.test/en/\n');
  });

  it("names a calendar conflict's nights and calendar, and nothing of a booking beyond the link", () => {
    const email = noticeEmail(kinds[5], SITE);
    expect(email.text).toContain('du 2027-06-02 au 2027-06-04');
    expect(email.text).toContain('https://cal.example/x.ics');
    expect(email.text).not.toContain('bk-');
  });
});
