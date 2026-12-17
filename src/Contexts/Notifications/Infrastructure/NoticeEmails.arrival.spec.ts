import { noticeEmail, recipientOf } from './NoticeEmails';

const site = 'https://akoste.test';

describe('The notices of a paid stay, as emails (ADR 118)', () => {
  it('tells the host a card payment is received, that the booking is now confirmed, and that the payout follows the arrival', () => {
    const notice = {
      id: 'n-1',
      kind: 'stay-paid' as const,
      hostId: 'host-1',
      bookingId: 'b-1',
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      lang: 'fr',
    };
    const email = noticeEmail(notice, site);
    expect(email.subject).toBe('Réservation confirmée\u00A0: le séjour est payé');
    expect(email.text).toContain(
      'La réservation du 2 au 5 mars 2027 est confirmée\u00A0: le voyageur l’a payée par carte.'.replace('’', "'"),
    );
    expect(email.text).toContain("une fois l'arrivée confirmée");
    expect(recipientOf(notice)).toEqual({ accountId: 'host-1' });
  });

  it('sends the traveller the instructions with the arrival hour in the listing time zone', () => {
    const notice = {
      id: 'n-2',
      kind: 'arrival-instructions' as const,
      accountId: 'traveller-1',
      bookingId: 'b-1',
      arrivesAt: '2027-03-02T14:00:00.000Z',
      timeZone: 'Europe/Paris',
      instructions: 'Key box code 1234',
      lang: 'en',
    };
    const email = noticeEmail(notice, site);
    expect(email.text).toContain('15:00');
    expect(email.text).toContain('Europe/Paris');
    expect(email.text).toContain('Key box code 1234');
    expect(recipientOf(notice)).toEqual({ accountId: 'traveller-1' });
  });

  it('invites the traveller to write to the host when there are no instructions', () => {
    const email = noticeEmail(
      {
        id: 'n-3',
        kind: 'arrival-instructions',
        accountId: 'traveller-1',
        bookingId: 'b-1',
        arrivesAt: '2027-03-02T14:00:00.000Z',
        timeZone: 'Europe/Paris',
        instructions: null,
        lang: 'fr',
      },
      site,
    );
    expect(email.text).toContain("Votre hôte n'a pas laissé d'instructions");
  });

  it('tells the host when the payout is released at the latest, in the listing time zone (ADR 121)', () => {
    const email = noticeEmail(
      {
        id: 'n-4',
        kind: 'stay-paid',
        hostId: 'host-1',
        bookingId: 'b-1',
        checkIn: '2027-03-02',
        checkOut: '2027-03-05',
        releasedBy: '2027-03-03T14:00:00.000Z',
        timeZone: 'Europe/Paris',
        lang: 'fr',
      },
      site,
    );
    expect(email.text).toContain('libéré au plus tard le 3 mars 2027');
    expect(email.text).toContain('15:00');
    expect(email.text).toContain('rythme de versement');
  });

  it('confirms the traveller their payment: the amount, when it was received, and the booking to see (ADR 121)', () => {
    const notice = {
      id: 'n-5',
      kind: 'payment-confirmed' as const,
      accountId: 'traveller-1',
      bookingId: 'b-1',
      amount: 32050,
      currency: 'EUR',
      paidAt: '2027-02-10T09:30:00.000Z',
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      timeZone: 'Europe/Paris',
      lang: 'fr',
    };
    const fr = noticeEmail(notice, site);
    expect(fr.subject).toBe('Votre paiement est confirmé');
    expect(fr.text).toMatch(/320,50\s€/);
    expect(fr.text).toContain('10 février 2027');
    expect(fr.text).toContain('10:30');
    expect(fr.text).toContain('https://akoste.test/bookings/#b-1');
    const en = noticeEmail({ ...notice, lang: 'en' }, site);
    expect(en.subject).toBe('Your payment is confirmed');
    expect(en.text).toContain('€320.50');
    expect(en.text).toContain('https://akoste.test/en/bookings/#b-1');
    expect(recipientOf(notice)).toEqual({ accountId: 'traveller-1' });
  });
});
