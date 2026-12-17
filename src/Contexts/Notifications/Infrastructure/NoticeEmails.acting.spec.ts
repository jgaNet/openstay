import { noticeEmail, recipientOf } from './NoticeEmails';

const site = 'https://akoste.test';
const notice = (lang: string) => ({
  id: 'session-1',
  kind: 'administrator-acting' as const,
  accountId: 'host-1',
  startedAt: '2026-12-07T10:00:00.000Z',
  endsAt: '2026-12-07T11:00:00.000Z',
  reason: 'Add the settings to the example listings, at your request',
  lang,
});

describe('An administrator of Akoste acting on an account, as an email (ADR 125)', () => {
  it('tells the account in French that Akoste acts on it, from when until when, why, and where to write if unexpected', () => {
    const email = noticeEmail(notice('fr'), site);

    expect(email.subject).toBe('Un administrateur d’Akoste agit sur votre compte');
    expect(email.text).toBe(
      'Bonjour,\n\nUn administrateur d’Akoste agit sur votre compte du 7 décembre 2026 à 10:00 (UTC) jusqu’au ' +
        '7 décembre 2026 à 11:00 (UTC), pour cette raison\u00A0:\n\n    Add the settings to the example listings, at your request\n\n' +
        'Si vous ne vous y attendiez pas, écrivez au support d’Akoste\u00A0: https://akoste.test/support/' +
        '\n\n—\nAkoste\nCet e-mail vous est envoyé par Akoste.',
    );
    expect(recipientOf(notice('fr'))).toEqual({ accountId: 'host-1' });
  });

  it('tells it in English to an account that reads English, naming no administrator', () => {
    const email = noticeEmail(notice('en'), site);

    expect(email.subject).toBe('An administrator of Akoste is acting on your account');
    expect(email.text).toBe(
      'Hello,\n\nAn administrator of Akoste is acting on your account from 7 December 2026 at 10:00 (UTC) until ' +
        '7 December 2026 at 11:00 (UTC), for this reason:\n\n    Add the settings to the example listings, at your request\n\n' +
        "If you did not expect it, write to Akoste's support: https://akoste.test/en/support/" +
        '\n\n—\nAkoste\nThis email was sent by Akoste.',
    );
  });
});
