import { noticeEmail, recipientOf } from './NoticeEmails';

const site = 'https://openstay.test';

describe('The notices of a paid stay, as emails (ADR 118)', () => {
  it('tells the host a card payment is received and that the payout follows the arrival', () => {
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
    expect(email.subject).toBe('Paiement reçu pour un séjour');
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
});
