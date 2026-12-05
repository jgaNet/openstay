import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';

/** A notice as an email reads it: its subject and its plain text. */
export interface NoticeEmail {
  subject: string;
  text: string;
}

type Lang = 'fr' | 'en';

/** The language a notice is written in: French when the account reads French, English otherwise (feature 86). */
const languageOf = (lang: string): Lang => (lang.toLowerCase().startsWith('fr') ? 'fr' : 'en');

/**
 * Each notice worded as an email, in the language it was owed in, with the page of the site where the person acts on it. The
 * site serves French at its root and English under `/en` (`site/`). The text says what happened and where to look; it never
 * carries more than the notice does, so nothing the site would hide (an address, an amount) leaves by email.
 */
export function noticeEmail(notice: NoticeToSend, site: string): NoticeEmail {
  const lang = languageOf(notice.lang);
  const root = site.replace(/\/+$/, '');
  const page = (path: string) => `${root}${lang === 'en' ? '/en' : ''}/${path}`;
  const signature =
    lang === 'fr'
      ? '\n\n—\nOpenStay\nCet e-mail vous est envoyé par OpenStay.'
      : '\n\n—\nOpenStay\nThis email was sent by OpenStay.';

  switch (notice.kind) {
    case 'email-verification':
      return lang === 'fr'
        ? {
            subject: `Votre code OpenStay : ${notice.code}`,
            text:
              `Bonjour,\n\nVoici le code pour confirmer votre adresse e-mail sur OpenStay :\n\n    ${notice.code}\n\n` +
              `Il est valable quelques minutes. Si vous n'avez rien demandé, ignorez cet e-mail : votre compte reste inchangé.` +
              signature,
          }
        : {
            subject: `Your OpenStay code: ${notice.code}`,
            text:
              `Hello,\n\nHere is the code to confirm your email address on OpenStay:\n\n    ${notice.code}\n\n` +
              `It is valid for a few minutes. If you did not ask for it, ignore this email: your account is unchanged.` +
              signature,
          };

    case 'booking-confirmed':
      return lang === 'fr'
        ? {
            subject: 'Nouvelle réservation confirmée',
            text:
              `Bonjour,\n\nUn séjour vient d'être réservé dans votre logement.\n\nVoir la réservation : ${page('host/')}` +
              signature,
          }
        : {
            subject: 'New booking confirmed',
            text: `Hello,\n\nA stay was just booked at your place.\n\nSee the booking: ${page('host/')}` + signature,
          };

    case 'booking-requested':
      return lang === 'fr'
        ? {
            subject: 'Une demande de réservation attend votre réponse',
            text:
              `Bonjour,\n\nUn voyageur demande à réserver votre logement. Acceptez ou refusez la demande avant qu'elle n'expire.\n\n` +
              `Répondre : ${page('host/')}` +
              signature,
          }
        : {
            subject: 'A booking request is waiting for you',
            text:
              `Hello,\n\nA traveller asks to book your place. Accept or decline the request before it expires.\n\n` +
              `Answer: ${page('host/')}` +
              signature,
          };

    case 'booking-cancelled':
      return lang === 'fr'
        ? {
            subject: 'Votre séjour a été annulé',
            text:
              `Bonjour,\n\nVotre séjour a été annulé par OpenStay. Ce qui vous est dû vous sera remboursé.\n\n` +
              `Voir vos réservations : ${page('bookings/')}` +
              signature,
          }
        : {
            subject: 'Your stay was cancelled',
            text:
              `Hello,\n\nYour stay was cancelled by OpenStay. What you are owed will be refunded.\n\n` +
              `See your bookings: ${page('bookings/')}` +
              signature,
          };

    case 'message':
      return lang === 'fr'
        ? {
            subject: 'Nouveau message sur OpenStay',
            text: `Bonjour,\n\nVous avez reçu un nouveau message.\n\nLe lire : ${page('bookings/')}` + signature,
          }
        : {
            subject: 'New message on OpenStay',
            text: `Hello,\n\nYou have a new message.\n\nRead it: ${page('bookings/')}` + signature,
          };

    case 'calendar-conflict':
      return lang === 'fr'
        ? {
            subject: 'Conflit de calendrier sur une réservation',
            text:
              `Bonjour,\n\nUn calendrier lié à votre logement bloque des nuits déjà réservées sur OpenStay, ` +
              `du ${notice.from} au ${notice.to}. Vérifiez votre calendrier pour éviter une double réservation.\n\n` +
              `Calendrier en cause : ${notice.url}\nVoir la réservation : ${page('host/')}` +
              signature,
          }
        : {
            subject: 'Calendar conflict with a booking',
            text:
              `Hello,\n\nA calendar linked to your place blocks nights already booked on OpenStay, ` +
              `from ${notice.from} to ${notice.to}. Check your calendar to avoid a double booking.\n\n` +
              `Calendar involved: ${notice.url}\nSee the booking: ${page('host/')}` +
              signature,
          };
  }
}

/** Who a notice is for: the account the email goes to (a verification's address is the notice's own, the one to verify). */
export function recipientOf(notice: NoticeToSend): { accountId: string; address?: string } {
  switch (notice.kind) {
    case 'email-verification':
      return { accountId: notice.accountId, address: notice.email };
    case 'booking-confirmed':
    case 'booking-requested':
    case 'calendar-conflict':
      return { accountId: notice.hostId };
    case 'booking-cancelled':
    case 'message':
      return { accountId: notice.accountId };
  }
}
