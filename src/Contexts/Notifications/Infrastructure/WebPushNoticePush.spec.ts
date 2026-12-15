import { pushMessageOf } from '@Contexts/Notifications/Infrastructure/WebPushNoticePush';

const site = 'https://openstay.example.test/';

describe('a notice worded as a push', () => {
  it('pushes the four notices a person acts on at once, in their language, with the page to open', () => {
    expect(
      pushMessageOf({ id: 'n1', kind: 'message', accountId: 'a', conversationId: 'c 1', lang: 'fr' }, site),
    ).toEqual({
      title: 'Nouveau message',
      body: 'Vous avez reçu un nouveau message sur Akoste.',
      url: 'https://openstay.example.test/messages/#c%201',
      tag: 'conversation-c 1',
    });
    expect(
      pushMessageOf({ id: 'n2', kind: 'booking-requested', hostId: 'h', bookingId: 'b1', lang: 'en' }, site),
    ).toMatchObject({ title: 'Booking request', url: 'https://openstay.example.test/en/request/#b1', tag: 'n2' });
    expect(
      pushMessageOf({ id: 'n3', kind: 'booking-confirmed', hostId: 'h', bookingId: 'b1', lang: 'fr' }, site),
    ).toMatchObject({ title: 'Réservation confirmée', url: 'https://openstay.example.test/host/' });
    expect(
      pushMessageOf({ id: 'n4', kind: 'booking-cancelled', accountId: 'a', bookingId: 'b1', lang: 'en' }, site),
    ).toMatchObject({ title: 'Booking cancelled', url: 'https://openstay.example.test/en/bookings/#b1' });
  });

  it('pushes each administrator the message an account wrote to the team, opening the team channel (ADR 153)', () => {
    expect(
      pushMessageOf({ id: 'n6', kind: 'team-message', accountId: 'admin', conversationId: 'tc1', lang: 'en' }, site),
    ).toEqual({
      title: 'Message to the team',
      body: 'An account wrote to the Akoste team.',
      url: 'https://openstay.example.test/en/messages/#inbox-tc1',
      tag: 'team-conversation-tc1',
    });
  });

  it('leaves the other notices to the email', () => {
    expect(
      pushMessageOf(
        { id: 'n5', kind: 'email-verification', accountId: 'a', email: 'a@example.com', code: '123456', lang: 'en' },
        site,
      ),
    ).toBeNull();
  });
});
