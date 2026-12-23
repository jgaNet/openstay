import { noticeEmail, recipientOf } from './NoticeEmails';
import { notificationWordsOf } from './NotificationWording';
import { pushMessageOf } from './WebPushNoticePush';

const site = 'https://akoste.test';

describe('The notice of a request its traveller withdrew (the withdraw-a-request storm)', () => {
  const notice = (lang: string) => ({
    id: 'n-1',
    kind: 'booking-withdrawn' as const,
    hostId: 'host-1',
    bookingId: 'bk-1',
    checkIn: '2027-03-03',
    checkOut: '2027-03-05',
    lang,
  });

  it('tells the host by email, in French, which days, and that the nights are free again', () => {
    const email = noticeEmail(notice('fr'), site);
    expect(email.subject).toBe('Un voyageur a retiré sa demande de réservation');
    expect(email.text).toContain('Le voyageur a retiré sa demande de réservation du 3 mars au 5 mars 2027');
    expect(email.text).toContain('Ses nuits sont de nouveau libres');
    expect(email.text).toContain('https://akoste.test/host-bookings/?from=2027-03-03&to=2027-03-05#bk-1');
    expect(recipientOf(notice('fr'))).toEqual({ accountId: 'host-1' });
  });

  it('tells the host by email in English', () => {
    const email = noticeEmail(notice('en'), site);
    expect(email.subject).toBe('A traveller withdrew their booking request');
    expect(email.text).toContain('The traveller withdrew their booking request from 3 March to 5 March 2027');
    expect(email.text).toContain('https://akoste.test/en/host-bookings/?from=2027-03-03&to=2027-03-05#bk-1');
  });

  it('is listed in the inbox and never pushed', () => {
    expect(pushMessageOf(notice('fr'), site)).toBeNull();
    expect(notificationWordsOf(notice('en'))).toEqual({
      title: 'Request withdrawn',
      body: 'The traveller withdrew their request before you answered: its nights are free again.',
      url: '/en/host-bookings/?from=2027-03-03&to=2027-03-05#bk-1',
    });
  });
});
