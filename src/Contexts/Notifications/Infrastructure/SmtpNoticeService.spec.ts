import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';

import { noticeEmail, recipientOf } from './NoticeEmails';
import { OutgoingEmail, SmtpNoticeService } from './SmtpNoticeService';
import { StampImage } from './WelcomeStampImage';

const SITE = 'https://akoste.test/';
const FROM = 'Akoste <akoste@exostic.test>';

function serviceWith(addresses: Record<string, string>, fails = false, stampImage?: StampImage) {
  const sent: OutgoingEmail[] = [];
  const service = new SmtpNoticeService(
    async email => {
      if (fails) throw new Error('421 try again later');
      sent.push(email);
    },
    { addressOf: async (accountId: string) => addresses[accountId] ?? null },
    FROM,
    SITE,
    stampImage,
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

    expect(await service.send(verification)).toEqual({ accepted: true });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: FROM,
      to: 'new@example.com',
      subject: 'Votre code Akoste\u00A0: 424242',
      messageId: '<req-1@exostic.test>',
    });
    expect(sent[0].text).toContain('    424242');
    // The same email laid out in the site's design: the code set apart, the subject as its title.
    expect(sent[0].html).toContain('>424242</p>');
    expect(sent[0].html).toContain('<h1');
    expect(sent[0].html).toContain('https://akoste.test/brand/akoste-icon-150.png');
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

    expect(accepted).toEqual({ accepted: true });
    expect(sent[0]).toMatchObject({ to: 'host@example.com', subject: 'A booking request is waiting for you' });
    // The request's own page, where its host accepts or declines it.
    expect(sent[0].text).toContain('https://akoste.test/en/request/#bk-1');
  });

  it('carries the welcome stamp inside the welcome email, drawn as the passport draws it, and shows it from there (ADR 145)', async () => {
    const { service, sent } = serviceWith({ 'acc-1': 'camille@example.com' });

    expect(
      await service.send({ id: 'w-1', kind: 'welcome', accountId: 'acc-1', on: '2026-12-11', lang: 'fr' }),
    ).toEqual({ accepted: true });

    const [email] = sent;
    expect(email.attachments).toHaveLength(1);
    const [image] = email.attachments!;
    expect(image).toMatchObject({
      filename: 'welcome-stamp.png',
      contentType: 'image/png',
      cid: 'welcome-stamp.w-1@exostic.test',
    });
    expect(image.content.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(email.html).toContain('<img src="cid:welcome-stamp.w-1@exostic.test" width="180" height="180"');
    expect(email.html).toContain('alt="Bienvenue, Akoste, 11 décembre 2026"');
    expect(email.html).not.toContain('role="img"');
  });

  it('draws the welcome stamp in HTML when it cannot be drawn as an image, and sends nothing attached', async () => {
    const { service, sent } = serviceWith({ 'acc-1': 'camille@example.com' }, false, async () => null);

    await service.send({ id: 'w-2', kind: 'welcome', accountId: 'acc-1', on: '2026-12-11', lang: 'en' });

    expect(sent[0].attachments).toBeUndefined();
    expect(sent[0].html).not.toContain('cid:');
    expect(sent[0].html).toContain('role="img" aria-label="Welcome, Akoste, 11 December 2026"');
  });

  it('attaches nothing to any other notice', async () => {
    const drawn: unknown[] = [];
    const { service, sent } = serviceWith({ 'acc-1': 'camille@example.com' }, false, async stamp => {
      drawn.push(stamp);
      return Buffer.from('never');
    });

    await service.send(verification);

    expect(drawn).toEqual([]);
    expect(sent[0].attachments).toBeUndefined();
  });

  it('is not accepted when the SMTP server refuses, so that the notice is offered again, and says why', async () => {
    const { service } = serviceWith({}, true);
    expect(await service.send(verification)).toEqual({ accepted: false, why: '421 try again later' });
  });

  it("says the server's reply as nodemailer gives it, with no address in it", async () => {
    const refusal = Object.assign(new Error('Invalid login'), {
      responseCode: 550,
      response: '550 5.1.1 <new@example.com>: Recipient address rejected',
    });
    const service = new SmtpNoticeService(
      async () => {
        throw refusal;
      },
      { addressOf: async () => null },
      FROM,
      SITE,
    );

    expect(await service.send(verification)).toEqual({
      accepted: false,
      why: '550 5.1.1 <***@***>: Recipient address rejected',
    });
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

    expect(accepted).toEqual({ accepted: true });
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
    {
      id: 'i',
      kind: 'password-reset',
      accountId: 'acc 1',
      token: 'A'.repeat(43),
      expiresAt: '2027-06-02T10:30:00.000Z',
      lang: 'fr',
    },
    { id: 'j', kind: 'password-changed', accountId: 'a', at: '2027-06-02T10:00:00.000Z', lang: 'fr' },
    {
      id: 'k',
      kind: 'email-changed',
      accountId: 'a',
      previousEmail: 'old@example.com',
      email: 'jane.new@example.org',
      at: '2027-06-02T10:00:00.000Z',
      lang: 'fr',
    },
  ];

  it('writes every kind in French and in English, each with a subject and a signed text', () => {
    for (const notice of kinds) {
      for (const lang of ['fr', 'en']) {
        const email = noticeEmail({ ...notice, lang }, SITE);
        expect(email.subject.length).toBeGreaterThan(5);
        expect(email.text).toContain('Akoste');
      }
    }
  });

  it('links French to the root of the site and English under /en, and any other language reads English', () => {
    const fr = noticeEmail({ id: 'c', kind: 'booking-cancelled', accountId: 'a', bookingId: 'b', lang: 'fr-FR' }, SITE);
    const de = noticeEmail({ id: 'c', kind: 'booking-cancelled', accountId: 'a', bookingId: 'b', lang: 'de' }, SITE);
    expect(fr.text).toContain('https://akoste.test/bookings/');
    expect(fr.subject).toBe('Votre séjour a été annulé');
    expect(de.text).toContain('https://akoste.test/en/bookings/');
  });

  it('tells the traveller their request was accepted, and links the booking where they pay it (ADR 120)', () => {
    const fr = noticeEmail({ id: 'f', kind: 'booking-accepted', accountId: 'a', bookingId: 'bk-1', lang: 'fr' }, SITE);
    const en = noticeEmail({ id: 'f', kind: 'booking-accepted', accountId: 'a', bookingId: 'bk-1', lang: 'en' }, SITE);
    expect(fr.subject).toBe('Votre demande de réservation est acceptée');
    expect(fr.text).toContain('https://akoste.test/bookings/#bk-1');
    expect(en.subject).toBe('Your booking request was accepted');
    expect(en.text).toContain('https://akoste.test/en/bookings/#bk-1');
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
    expect(declined.text).toContain('https://akoste.test/\n');
    expect(expired.subject).toBe('Your booking request expired');
    expect(expired.text).toContain('https://akoste.test/en/\n');
  });

  it("names a calendar conflict's nights and calendar, and nothing of a booking beyond the link", () => {
    const email = noticeEmail(kinds[5], SITE);
    expect(email.text).toContain('du 2027-06-02 au 2027-06-04');
    expect(email.text).toContain('https://cal.example/x.ics');
    expect(email.text).not.toContain('bk-');
  });

  describe('in HTML', () => {
    it('says what the text says: the subject, each paragraph, and the page to act on as a button with its label', () => {
      const email = noticeEmail(
        { id: 'r', kind: 'booking-requested', hostId: 'h', bookingId: 'bk 1', lang: 'fr' },
        SITE,
      );
      expect(email.html).toMatch(/^<!doctype html><html lang="fr">/);
      expect(email.html).toContain('Une demande de réservation attend votre réponse</h1>');
      expect(email.html).toContain(
        'Un voyageur demande à réserver votre logement. Acceptez ou refusez la demande avant qu&#39;elle n&#39;expire.',
      );
      expect(email.html).toContain('href="https://akoste.test/request/#bk%201"');
      expect(email.html).toContain('>Accepter ou refuser</a>');
      expect(email.html).toContain('Cet e-mail vous est envoyé par Akoste');
    });

    it('never reads what a person wrote as markup: a host’s instructions and an administrator’s reason are text', () => {
      const arrival = noticeEmail(
        {
          id: 'a',
          kind: 'arrival-instructions',
          accountId: 'acc',
          bookingId: 'bk',
          arrivesAt: '2027-03-01T15:00:00.000Z',
          timeZone: 'Europe/Paris',
          instructions: 'Key box <script>alert(1)</script> & "door" 4',
          lang: 'en',
        },
        SITE,
      );
      expect(arrival.html).not.toContain('<script>');
      expect(arrival.html).toContain('Key box &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;door&quot; 4');
      expect(arrival.text).toContain('Key box <script>alert(1)</script> & "door" 4');
      const acting = noticeEmail(
        {
          id: 'b',
          kind: 'administrator-acting',
          accountId: 'acc',
          startedAt: '2027-03-01T15:00:00.000Z',
          endsAt: '2027-03-01T16:00:00.000Z',
          reason: '<img src=x onerror=alert(1)>',
          lang: 'fr',
        },
        SITE,
      );
      expect(acting.html).not.toContain('<img src=x');
      expect(acting.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    });

    it('lays out every kind, in French and in English, with its subject as its title', () => {
      for (const notice of kinds) {
        for (const lang of ['fr', 'en']) {
          const email = noticeEmail({ ...notice, lang }, SITE);
          expect(email.html).toContain(`<html lang="${lang}">`);
          expect(email.html).toContain('</html>');
        }
      }
    });
  });

  it('sends the reset link with its token in the fragment, and tells of a changed password (ADR 128)', () => {
    const reset = noticeEmail(
      kinds.find(each => each.kind === 'password-reset')!,
      SITE,
    );
    expect(reset.text).toContain(`https://akoste.test/reset/#account=acc%201&token=${'A'.repeat(43)}`);
    expect(reset.html).toContain(`href="https://akoste.test/reset/#account=acc%201&amp;token=${'A'.repeat(43)}"`);
    const changed = noticeEmail({ ...kinds.find(each => each.kind === 'password-changed')!, lang: 'en' }, SITE);
    expect(changed.subject).toBe('Your password was changed');
    expect(changed.text).toContain('Every session opened before was signed out.');
  });

  it('tells the address an email left, with the new one told only in part (ADR 155)', () => {
    const notice = kinds.find(each => each.kind === 'email-changed')!;
    expect(recipientOf(notice)).toEqual({
      accountId: 'a',
      address: 'old@example.com',
    });
    const fr = noticeEmail(notice, SITE);
    expect(fr.subject).toBe('L’adresse email de votre compte a été changée');
    expect(fr.text).toContain('j•••@example.org');
    expect(fr.text).not.toContain('jane.new@example.org');
    const en = noticeEmail({ ...notice, lang: 'en' }, SITE);
    expect(en.subject).toBe('The email of your account was changed');
    expect(en.text).toContain('Every session opened before was signed out.');
  });
});
