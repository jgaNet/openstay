import { noticeEmail, payWithin, recipientOf } from './NoticeEmails';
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

  it('tells the host a stay is booked and awaits its payment, and how long the traveller has (a notice owed before ADR 165)', () => {
    const notice = {
      id: 'n-1',
      kind: 'booking-confirmed' as const,
      hostId: 'host-1',
      bookingId: 'bk-1',
      payWithinMinutes: 60,
      lang: 'fr',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Nouvelle réservation – en attente de paiement');
    expect(email.subject).not.toMatch(/confirmée/);
    expect(email.text).toContain("Il n'est pas encore payé : le voyageur a 1 heure pour le payer.");
    expect(email.text).toContain('devient caduque');
    expect(pushMessageOf(notice, site)?.title).toBe('Nouvelle réservation – en attente de paiement');
    expect(notificationWordsOf(notice)?.body).toContain('1 heure pour le payer');
  });

  it('tells the host the stay’s dates and its deadline, in the listing’s time zone, and that they will be told when it is paid (ADR 165)', () => {
    const notice = {
      id: 'n-5',
      kind: 'booking-confirmed' as const,
      hostId: 'host-1',
      bookingId: 'bk-1',
      awaitingPayment: true,
      checkIn: '2026-12-18',
      checkOut: '2026-12-21',
      dueBy: '2026-12-18T13:30:00.000Z',
      timeZone: 'Europe/Paris',
      payWithinMinutes: 1380,
      lang: 'fr',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Nouvelle réservation – en attente de paiement');
    expect(email.text).toContain(
      "Un séjour du 18 au 21 décembre 2026 vient d'être réservé dans votre logement. Il n'est pas encore payé : " +
        "le voyageur a jusqu'au 18 décembre 2026 à 14:30 (Europe/Paris) (dans 23 heures) pour le payer.",
    );
    expect(email.text).toContain(
      'nous vous écrirons dès que le paiement est reçu, la réservation étant alors confirmée',
    );
    expect(pushMessageOf(notice, site)?.body).toBe(
      "Un séjour vient d'être réservé dans votre logement ; il n'est pas encore payé. " +
        "Le voyageur a jusqu'au 18 décembre 2026 à 14:30 (Europe/Paris) pour le payer.",
    );
    const en = noticeEmail({ ...notice, lang: 'en', checkOut: '2027-01-02', timeZone: null }, site);
    expect(en.subject).toBe('New booking – awaiting payment');
    expect(en.text).toContain('A stay from 18 December 2026 to 2 January 2027 was just booked at your place.');
    expect(en.text).toContain(
      'the traveller has until 18 December 2026 at 13:30 (UTC) (within 23 hours) to pay for it.',
    );
  });

  it('never tells a stay not paid yet confirmed, even when no time is left to say (ADR 165)', () => {
    const notice = {
      id: 'n-6',
      kind: 'booking-confirmed' as const,
      hostId: 'host-1',
      bookingId: 'bk-1',
      awaitingPayment: true,
      lang: 'en',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('New booking – awaiting payment');
    expect(email.text).toContain('It is not paid yet: the traveller still has to pay for it.');
    expect(pushMessageOf(notice, site)?.title).toBe('New booking – awaiting payment');
  });

  it('keeps the words of a confirmed stay for a free stay', () => {
    const notice = { id: 'n-2', kind: 'booking-confirmed' as const, hostId: 'host-1', bookingId: 'bk-1', lang: 'en' };
    expect(noticeEmail(notice, site).subject).toBe('New booking confirmed');
    expect(pushMessageOf(notice, site)?.title).toBe('Booking confirmed');
  });

  it('tells the host a booking lapsed and its nights are free again', () => {
    const notice = { id: 'n-3', kind: 'booking-lapsed' as const, hostId: 'host-1', bookingId: 'bk-1', lang: 'fr' };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Réservation caduque : le séjour n’a pas été payé');
    expect(email.text).toContain('ses nuits sont de nouveau libres');
    expect(email.text).toContain('https://akoste.test/host/');
    expect(recipientOf(notice)).toEqual({ accountId: 'host-1' });
    expect(notificationWordsOf(notice)).toEqual({
      title: 'Réservation caduque',
      body: "Le voyageur n'a pas payé à temps : la réservation est caduque et ses nuits sont de nouveau libres.",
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
