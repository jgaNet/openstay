import { noticeEmail, recipientOf } from './NoticeEmails';

const site = 'https://openstay.test';

describe('The emails of an invoice (ADR 149)', () => {
  it('asks the host in French for their invoicing details, on their payouts page', () => {
    const notice = {
      id: 'awaiting-inv-1',
      kind: 'invoice-awaiting-host' as const,
      hostId: 'host-1',
      bookingId: 'bk-1',
      lang: 'fr',
    };
    const email = noticeEmail(notice, site);

    expect(email.subject).toBe('Un voyageur attend sa facture');
    expect(email.text).toContain('attend vos coordonnées de facturation');
    expect(email.text).toContain('https://openstay.test/host/payouts/#invoicing');
    expect(recipientOf(notice)).toEqual({ accountId: 'host-1' });
  });

  it('tells the traveller in English that their invoice is ready, with its number and its page', () => {
    const notice = {
      id: 'issued-inv-1',
      kind: 'invoice-issued' as const,
      accountId: 'traveller-1',
      bookingId: 'bk-1',
      number: '2026-0001',
      lang: 'en',
    };
    const email = noticeEmail(notice, site);

    expect(email.subject).toBe('Your invoice 2026-0001 is ready');
    expect(email.text).toContain('Invoice 2026-0001 for your stay was issued by your host');
    expect(email.text).toContain('https://openstay.test/en/invoice/?booking=bk-1');
    expect(recipientOf(notice)).toEqual({ accountId: 'traveller-1' });
  });
});
