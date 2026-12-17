import { noticeEmail, payWithin, recipientOf } from './NoticeEmails';
import { frenchTypography } from './FrenchTypography';
import { notificationWordsOf } from './NotificationWording';
import { pushMessageOf } from './WebPushNoticePush';

const site = 'https://akoste.test';

describe('The notices of a payment deadline (the payment-deadline storm)', () => {
  it('says how long is left to pay, in minutes under an hour and in hours after', () => {
    expect(payWithin(15, 'fr')).toBe('15 minutes');
    expect(payWithin(1, 'en')).toBe('1 minute');
    expect(payWithin(60, 'fr')).toBe('1 heure');
    expect(payWithin(1440, 'en')).toBe('24 hours');
    expect(payWithin(0.2, 'fr')).toBe('1 minute');
  });

  it('tells the host a stay is booked and awaits its payment, and how long the traveller has', () => {
    const notice = {
      id: 'n-1',
      kind: 'booking-confirmed' as const,
      hostId: 'host-1',
      bookingId: 'bk-1',
      payWithinMinutes: 60,
      lang: 'fr',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Nouvelle réservation, en attente de paiement');
    expect(email.text).toContain('Le voyageur a 1 heure pour le payer');
    expect(email.text).toContain('devient caduque');
    expect(pushMessageOf(notice, site)?.title).toBe('Nouvelle réservation, en attente de paiement');
    expect(notificationWordsOf(notice)?.body).toContain('1 heure pour le payer');
  });

  it('keeps the words of a confirmed stay for a free stay, and for a notice owed before', () => {
    const notice = { id: 'n-2', kind: 'booking-confirmed' as const, hostId: 'host-1', bookingId: 'bk-1', lang: 'en' };
    expect(noticeEmail(notice, site).subject).toBe('New booking confirmed');
    expect(pushMessageOf(notice, site)?.title).toBe('Booking confirmed');
  });

  it('tells the host a booking lapsed and its nights are free again', () => {
    const notice = { id: 'n-3', kind: 'booking-lapsed' as const, hostId: 'host-1', bookingId: 'bk-1', lang: 'fr' };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Réservation caduque\u00A0: le séjour n’a pas été payé');
    expect(email.text).toContain('ses nuits sont de nouveau libres');
    expect(email.text).toContain('https://akoste.test/host/');
    expect(recipientOf(notice)).toEqual({ accountId: 'host-1' });
    expect(notificationWordsOf(notice)).toEqual({
      title: 'Réservation caduque',
      body: "Le voyageur n'a pas payé à temps\u00A0: la réservation est caduque et ses nuits sont de nouveau libres.",
      url: '/host/',
    });
  });

  it('reminds the traveller how long they have left to pay, on their booking', () => {
    const notice = {
      id: 'n-4',
      kind: 'payment-reminder' as const,
      accountId: 'traveller-1',
      bookingId: 'bk-1',
      payWithinMinutes: 15,
      lang: 'en',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('15 minutes left to pay for your stay');
    expect(email.text).toContain('Pay for it within the next 15 minutes');
    expect(email.text).toContain('https://akoste.test/en/bookings/#bk-1');
    expect(recipientOf(notice)).toEqual({ accountId: 'traveller-1' });
    expect(pushMessageOf(notice, site)).toMatchObject({
      title: 'Pay for your stay',
      body: '15 minutes left to pay for your booking, or it lapses.',
      url: 'https://akoste.test/en/bookings/#bk-1',
    });
  });
});

describe('French typography in the notices', () => {
  it('keeps « ! ? ; : » and the guillemets with their words, so a sign never starts a line on its own', () => {
    expect(frenchTypography('Votre séjour est payé. Bon voyage !')).toBe('Votre séjour est payé. Bon voyage\u202F!');
    expect(frenchTypography('Une question ? Réservation caduque : le séjour ; « oui »')).toBe(
      'Une question\u202F? Réservation caduque\u00A0: le séjour\u202F; «\u00A0oui\u00A0»',
    );
    // A sign written without a space keeps none: a time, an address.
    expect(frenchTypography('à 10:00, https://akoste.test/')).toBe('à 10:00, https://akoste.test/');
  });

  it('is applied to the inbox and the push in French, never in English', () => {
    const paid = {
      id: 'n-9',
      kind: 'payment-confirmed' as const,
      accountId: 'trav-1',
      bookingId: 'bk-1',
      amount: 100,
      currency: 'EUR',
      paidAt: '2026-12-17T10:00:00.000Z',
      checkIn: '2026-12-24',
      checkOut: '2026-12-25',
      timeZone: null,
    };
    expect(notificationWordsOf({ ...paid, lang: 'fr' } as never)?.body).toBe(
      'Votre séjour est payé. Bon voyage\u202F!',
    );
    expect(notificationWordsOf({ ...paid, lang: 'en' } as never)?.body).toBe('Your stay is paid. Have a good trip!');
    const lapsedEn = { id: 'n-8', kind: 'booking-lapsed' as const, hostId: 'host-1', bookingId: 'bk-1', lang: 'en' };
    expect(noticeEmail(lapsedEn, site).subject).toBe('Booking lapsed: the stay was not paid');
  });
});
