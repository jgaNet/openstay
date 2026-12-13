import { noticeEmail, recipientOf } from './NoticeEmails';

const site = 'https://openstay.test';
const notice = (lang: string) => ({
  id: 'session-1',
  kind: 'administrator-acting' as const,
  accountId: 'host-1',
  startedAt: '2026-12-07T10:00:00.000Z',
  endsAt: '2026-12-07T11:00:00.000Z',
  reason: 'Add the settings to the example listings, at your request',
  lang,
});

describe('An administrator of Port Ouvert acting on an account, as an email (ADR 125)', () => {
  it('tells the account in French that Port Ouvert acts on it, from when until when, why, and where to write if unexpected', () => {
    const email = noticeEmail(notice('fr'), site);

    expect(email.subject).toBe('Un administrateur d’Port Ouvert agit sur votre compte');
    expect(email.text).toBe(
      'Bonjour,\n\nUn administrateur d’Port Ouvert agit sur votre compte du 7 décembre 2026 à 10:00 (UTC) jusqu’au ' +
        '7 décembre 2026 à 11:00 (UTC), pour cette raison :\n\n    Add the settings to the example listings, at your request\n\n' +
        'Si vous ne vous y attendiez pas, écrivez au support d’Port Ouvert : https://openstay.test/support/' +
        '\n\n—\nPort Ouvert\nCet e-mail vous est envoyé par Port Ouvert.',
    );
    expect(recipientOf(notice('fr'))).toEqual({ accountId: 'host-1' });
  });

  it('tells it in English to an account that reads English, naming no administrator', () => {
    const email = noticeEmail(notice('en'), site);

    expect(email.subject).toBe('An administrator of Port Ouvert is acting on your account');
    expect(email.text).toBe(
      'Hello,\n\nAn administrator of Port Ouvert is acting on your account from 7 December 2026 at 10:00 (UTC) until ' +
        '7 December 2026 at 11:00 (UTC), for this reason:\n\n    Add the settings to the example listings, at your request\n\n' +
        "If you did not expect it, write to Port Ouvert's support: https://openstay.test/en/support/" +
        '\n\n—\nPort Ouvert\nThis email was sent by Port Ouvert.',
    );
  });
});
