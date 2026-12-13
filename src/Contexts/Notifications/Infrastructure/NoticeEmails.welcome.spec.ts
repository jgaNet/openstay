import { noticeEmail, recipientOf } from './NoticeEmails';

const site = 'https://openstay.test';
const notice = (lang: string) => ({
  id: 'stamping-1',
  kind: 'welcome' as const,
  accountId: 'traveller-1',
  on: '2026-12-11',
  lang,
});

describe('The welcome email, once the email is verified and the passport stamped (ADR 145)', () => {
  it('tells the account in French its stamp and its day, how Port Ouvert works in a few lines, and where its passport is', () => {
    const email = noticeEmail(notice('fr'), site);

    expect(email.subject).toBe('Bienvenue sur Port Ouvert');
    expect(email.text).toContain(
      'votre passeport Port Ouvert a reçu son tampon de bienvenue, daté du 11 décembre 2026',
    );
    expect(email.text).toContain('sans commission');
    expect(email.text).toContain('Demandez un devis');
    expect(email.text).toContain('Pour héberger');
    expect(email.text).toContain('ne réserve ni ne publie jamais sans votre accord');
    expect(email.text).toContain('https://openstay.test/passport/');
    expect(email.html).toContain('href="https://openstay.test/passport/"');
    // The stamp itself, drawn without an image a mailbox would block, and said in the text.
    expect(email.html).toContain('aria-label="Bienvenue, Port Ouvert, 11 décembre 2026"');
    expect(email.html).toContain('11 DÉCEMBRE 2026');
    expect(email.html).not.toContain('<img src="https://openstay.test/stamp');
    expect(email.text).toContain('✦ BIENVENUE · PORT OUVERT · 11 DÉCEMBRE 2026 ✦');
    expect(recipientOf(notice('fr'))).toEqual({ accountId: 'traveller-1' });
  });

  it('tells it in English to an account that reads English, with the English passport page', () => {
    const email = noticeEmail(notice('en'), site);

    expect(email.subject).toBe('Welcome to Port Ouvert');
    expect(email.text).toContain('your Port Ouvert passport has its welcome stamp, dated 11 December 2026');
    expect(email.text).toContain('no commission');
    expect(email.text).toContain('https://openstay.test/en/passport/');
    expect(email.html).toContain('aria-label="Welcome, Port Ouvert, 11 December 2026"');
    expect(email.text).toContain('✦ WELCOME · PORT OUVERT · 11 DECEMBER 2026 ✦');
  });
});
