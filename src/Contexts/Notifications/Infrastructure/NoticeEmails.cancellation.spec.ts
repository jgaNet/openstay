import { frenchTypography } from './FrenchTypography';
import { noticeEmail, recipientOf, stayDays } from './NoticeEmails';
import { notificationWordsOf } from './NotificationWording';
import { pushMessageOf } from './WebPushNoticePush';

const site = 'https://akoste.test';

describe('The notices of a cancelled stay (the cancellation-notices storm)', () => {
  it('says a stay’s days in the account’s language', () => {
    expect(stayDays('2027-03-03', '2027-03-05', 'fr')).toBe('du 3 mars au 5 mars 2027');
    expect(stayDays('2027-03-03', '2027-03-05', 'en')).toBe('from 3 March to 5 March 2027');
    expect(stayDays(undefined, '2027-03-05', 'fr')).toBeNull();
  });

  it('tells the host the traveller cancelled, which days, and that the nights are free again', () => {
    const notice = {
      id: 'n-1',
      kind: 'host-booking-cancelled' as const,
      hostId: 'host-1',
      bookingId: 'bk-1',
      by: 'traveller' as const,
      checkIn: '2027-03-03',
      checkOut: '2027-03-05',
      lang: 'fr',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Un voyageur a annulé son séjour');
    expect(email.text).toContain('Le voyageur a annulé son séjour du 3 mars au 5 mars 2027.');
    expect(email.text).toContain('Ses nuits sont de nouveau libres');
    expect(email.text).toContain('https://akoste.test/host-bookings/?from=2027-03-03&to=2027-03-05#bk-1');
    expect(recipientOf(notice)).toEqual({ accountId: 'host-1' });
    expect(pushMessageOf(notice, site)).toEqual({
      title: 'Séjour annulé',
      body: frenchTypography(
        'Le voyageur a annulé son séjour du 3 mars au 5 mars 2027 : ses nuits sont de nouveau libres.',
      ),
      url: 'https://akoste.test/host-bookings/?from=2027-03-03&to=2027-03-05#bk-1',
      tag: 'n-1',
    });
    expect(notificationWordsOf(notice)?.title).toBe('Séjour annulé');
  });

  it('tells the host Akoste cancelled a stay of theirs', () => {
    const notice = {
      id: 'n-2',
      kind: 'host-booking-cancelled' as const,
      hostId: 'host-1',
      bookingId: 'bk-1',
      by: 'platform' as const,
      lang: 'en',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('A stay at your place was cancelled');
    expect(email.text).toContain('Akoste cancelled the stay.');
  });

  it('tells the traveller their host cancelled, and that what they paid is refunded in full', () => {
    const notice = {
      id: 'n-3',
      kind: 'booking-cancelled' as const,
      accountId: 'traveller-1',
      bookingId: 'bk-1',
      by: 'host' as const,
      checkIn: '2027-03-03',
      checkOut: '2027-03-05',
      lang: 'en',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Your stay was cancelled');
    expect(email.text).toContain('Your stay from 3 March to 5 March 2027 was cancelled by your host.');
    expect(email.text).toContain('What you paid will be refunded in full.');
    expect(email.text).toContain('https://akoste.test/en/bookings/#bk-1');
    expect(recipientOf(notice)).toEqual({ accountId: 'traveller-1' });
    expect(pushMessageOf(notice, site)?.body).toContain('by your host');
  });

  it('keeps the words of a cancellation by Akoste for a notice owed before who cancelled was said', () => {
    const notice = {
      id: 'n-4',
      kind: 'booking-cancelled' as const,
      accountId: 'traveller-1',
      bookingId: 'bk-1',
      lang: 'fr',
    };
    expect(noticeEmail(notice, site).text).toContain('Votre séjour a été annulé par Akoste.');
    expect(pushMessageOf(notice, site)?.body).toBe(
      'Votre séjour a été annulé par Akoste. Ce qui vous est dû vous sera remboursé.',
    );
  });
});
