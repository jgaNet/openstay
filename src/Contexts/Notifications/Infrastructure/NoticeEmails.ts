import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { frenchTypography } from '@Contexts/Notifications/Infrastructure/FrenchTypography';
import { awaitsPayment } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { WelcomeStamp } from '@Contexts/Notifications/Infrastructure/WelcomeStampImage';
import {
  accountSuspensionWords,
  listingReinstatedWords,
  moderationDecidedWords,
} from '@Contexts/Notifications/Infrastructure/ModerationNoticeWords';
import { hostBookingsPath } from './hostBookingsPath';

/** A notice as an email reads it: its subject, its plain text, and the same text laid out in the site's design. */
export interface NoticeEmail {
  subject: string;
  text: string;
  html: string;
}

type Lang = 'fr' | 'en';

/** The language a notice is written in: French when the account reads French, English otherwise (feature 86). */
const languageOf = (lang: string): Lang => (lang.toLowerCase().startsWith('fr') ? 'fr' : 'en');

/** An email's own words set as French sets them (`frenchTypography`); a quote of what someone wrote, a code and a link stay as they are. */
function typeset({ subject, blocks }: NoticeContent): NoticeContent {
  const t = frenchTypography;
  return {
    subject: t(subject),
    blocks: blocks.map(block => {
      switch (block.kind) {
        case 'paragraph':
          return { ...block, text: t(block.text) };
        case 'action':
          return {
            ...block,
            label: t(block.label),
            ...(block.sentence ? { sentence: t(block.sentence) } : {}),
            ...(block.reference ? { reference: { ...block.reference, label: t(block.reference.label) } } : {}),
          };
        case 'stamp':
          return { ...block, words: t(block.words) };
        default:
          return block;
      }
    }),
  };
}

/**
 * What an email says, once, as blocks both of its forms are rendered from, so that the text and the HTML never say two
 * things: a paragraph; a code to type, set apart; a quote of what someone wrote (a host's instructions, an administrator's
 * reason), set apart and never read as markup; the page where the person acts, as a link in the text and a button in the
 * HTML, with the sentence that leads to it and a reference line beside it when there is one; a stamp (the passport's welcome
 * stamp, ADR 145): the passport's own drawing, as an image the email carries inside it when the sender gives one (`stampImage`),
 * and otherwise drawn in the HTML with borders and text alone; a line in the text.
 */
type Block =
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; code: string }
  | { kind: 'quote'; text: string; indented?: boolean }
  | { kind: 'action'; label: string; url: string; sentence?: string; reference?: { label: string; url: string } }
  | { kind: 'stamp'; words: string; day: string };

interface NoticeContent {
  subject: string;
  blocks: Block[];
}

const paragraph = (text: string): Block => ({ kind: 'paragraph', text });
const stamp = (words: string, day: string): Block => ({ kind: 'stamp', words, day });
const action = (label: string, url: string, sentence?: string): Block => ({ kind: 'action', label, url, sentence });

/**
 * Each notice worded as an email, in the language it was owed in, with the page of the site where the person acts on it. The
 * site serves French at its root and English under `/en` (`site/`). The text says what happened and where to look; it never
 * carries more than the notice does, so nothing the site would hide (an address, an amount) leaves by email: the arrival
 * instructions are told to the traveller the site shows them to, the day they become theirs (ADR 118). The HTML says the same,
 * in the site's colours and type (`web/static/home.css`), with the site's logo served from the site itself.
 */
export function noticeEmail(
  notice: NoticeToSend,
  site: string,
  stampImage?: string,
  thread?: ThreadNamed,
): NoticeEmail {
  const lang = languageOf(notice.lang);
  const root = site.replace(/\/+$/, '');
  const page = (path: string) => `${root}${lang === 'en' ? '/en' : ''}/${path}`;
  const written = contentOf(notice, lang, page);
  const content = lang === 'fr' ? typeset(written) : written;
  const subject = thread ? threadSubject(thread, lang) : null;
  if (!thread || !subject)
    return {
      subject: content.subject,
      text: textOf(content, lang),
      html: htmlOf(content, lang, root, page(''), stampImage),
    };
  // In a thread the subject names what the thread is about (a stay, a conversation), the same for every email of it, and what
  // happened leads the preview a mailbox shows beside it (the HTML's hidden first line, the text's first line).
  const lead = threadLead(thread, content, lang);
  return {
    subject,
    text: `${lead}\n\n${textOf(content, lang)}`,
    html: htmlOf(content, lang, root, page(''), stampImage, lead),
  };
}

/**
 * What a thread is named by, read as the email is sent: a booking's stay (its listing's title, its first night and its day of
 * departure, YYYY-MM-DD), or a conversation (its listing's title and the other side's name, or the Akoste team).
 */
export type ThreadNamed =
  | { kind: 'stay'; title: string; checkIn: string; checkOut: string }
  | { kind: 'conversation'; title: string | null; name: string | null; team: boolean };

/**
 * The thread an email belongs to, so that a mailbox shows together what is about one thing: a booking (every notice that names one,
 * to its host as to its traveller, each in their own mailbox) or a conversation; null for a notice about the account itself. It is
 * the id of a root no email carries, which each email names as the one it follows (`In-Reply-To`, `References`): Apple Mail,
 * Outlook and Thunderbird thread by it; Gmail threads by it only when the subject is the same, which a thread's subject is.
 */
export function threadKeyOf(notice: NoticeToSend): string | null {
  if ('bookingId' in notice && typeof notice.bookingId === 'string' && notice.bookingId)
    return `booking-${notice.bookingId}`;
  if ('conversationId' in notice && typeof notice.conversationId === 'string' && notice.conversationId)
    return `conversation-${notice.conversationId}`;
  return null;
}

/** A thread's subject, the same for every email of it; null when nothing names it, and the email keeps its own. */
export function threadSubject(thread: ThreadNamed, lang: string): string | null {
  const fr = languageOf(lang) === 'fr';
  const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
  if (thread.kind === 'stay') {
    const title = clean(thread.title);
    return `${title ? `${title} · ` : ''}${stayRange(thread.checkIn, thread.checkOut, lang)}`;
  }
  const name = clean(thread.name);
  if (thread.team) return [fr ? 'Équipe Akoste' : 'Akoste team', name].filter(Boolean).join(' · ');
  const title = clean(thread.title);
  if (!title) return null;
  return [name, title].filter(Boolean).join(' · ');
}

/**
 * What leads a threaded email's preview, where the subject no longer says it: what happened, and the sentence that says it; for a
 * message, who wrote.
 */
function threadLead(thread: ThreadNamed, content: NoticeContent, lang: Lang): string {
  const fr = lang === 'fr';
  if (thread.kind === 'conversation' && thread.name) {
    const said = thread.team
      ? fr
        ? `${thread.name} a écrit à l’équipe Akoste.`
        : `${thread.name} wrote to the Akoste team.`
      : fr
        ? `${thread.name} vous a écrit.`
        : `${thread.name} wrote to you.`;
    return fr ? frenchTypography(said) : said;
  }
  const first = content.blocks.find(block => block.kind === 'paragraph');
  return first && first.kind === 'paragraph' ? `${content.subject} — ${first.text}` : content.subject;
}

/**
 * A stay's days in few words, as the locale writes a range: in figures in French, « 14/01/2027 – 15/01/2027 » (ADR 185),
 * "14–15 Jan 2027" in English.
 */
function stayRange(checkIn: string, checkOut: string, lang: string): string {
  const day = (on: string) => {
    const [y, m, d] = on.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const fr = languageOf(lang) === 'fr';
  return new Intl.DateTimeFormat(
    fr ? 'fr-FR' : 'en-GB',
    fr
      ? { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }
      : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  ).formatRange(day(checkIn), day(checkOut));
}

/**
 * The stamp a notice's email shows, as the passport draws it (`web/static/ink-stamp.js`): the welcome stamp of a welcome notice, its
 * words and its day as the passport page writes them in the account's language; null for every other notice.
 */
export function welcomeStampOf(notice: NoticeToSend): WelcomeStamp | null {
  if (notice.kind !== 'welcome') return null;
  const lang = languageOf(notice.lang);
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const [y, m, d] = notice.on.split('-').map(Number);
  // In figures in French, as the passport page dates it (« 11/12/2026 », ADR 185); "11 Dec 2026" in English.
  const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(
    locale,
    lang === 'fr'
      ? { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }
      : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  );
  return { accountId: notice.accountId, words: lang === 'fr' ? 'Bienvenue' : 'Welcome', day, locale };
}

function contentOf(notice: NoticeToSend, lang: Lang, page: (path: string) => string): NoticeContent {
  switch (notice.kind) {
    case 'stay-paid': {
      const releasedBy = notice.releasedBy ? arrivalTime(notice.releasedBy, notice.timeZone ?? 'UTC', lang) : null;
      return lang === 'fr'
        ? {
            subject: 'Réservation confirmée : le séjour est payé',
            blocks: [
              paragraph(
                `La réservation ${stayDates(notice.checkIn, notice.checkOut, lang)} est confirmée : le voyageur l'a payée par carte. ` +
                  `Le paiement est reçu par Akoste ; il vous sera versé une fois l'arrivée confirmée par le voyageur, ` +
                  `ou 24 heures après l'heure d'arrivée s'il ne signale rien. ` +
                  (releasedBy
                    ? `Sans signalement, le versement est libéré au plus tard le ${releasedBy}, puis viré selon votre rythme de versement. `
                    : '') +
                  `Vous n'avez rien à faire.`,
              ),
              action('Voir la réservation', page(hostBookingsPath(notice))),
            ],
          }
        : {
            subject: 'Booking confirmed: the stay is paid',
            blocks: [
              paragraph(
                `The booking ${stayDates(notice.checkIn, notice.checkOut, lang)} is confirmed: the traveller paid for it by card. ` +
                  `Akoste has received the payment; it will be paid out to you once the traveller confirms their arrival, ` +
                  `or 24 hours after the arrival time if they report nothing. ` +
                  (releasedBy
                    ? `If nothing is reported, the payout is released by ${releasedBy} at the latest, then transferred on your payout schedule. `
                    : '') +
                  `There is nothing for you to do.`,
              ),
              action('See the booking', page(hostBookingsPath(notice))),
            ],
          };
    }

    case 'payment-confirmed': {
      const paidAt = arrivalTime(notice.paidAt, notice.timeZone ?? 'UTC', lang);
      const amount = money(notice.amount, notice.currency, lang);
      const booking = page(`bookings/#${encodeURIComponent(notice.bookingId)}`);
      return lang === 'fr'
        ? {
            subject: 'Votre paiement est confirmé',
            blocks: [
              paragraph(
                `Votre paiement de ${amount} pour votre séjour du ${notice.checkIn} au ${notice.checkOut} ` +
                  `a bien été reçu le ${paidAt}. Votre réservation est payée.`,
              ),
              paragraph(`Vos instructions d'arrivée vous seront envoyées la veille de votre arrivée.`),
              action('Voir la réservation et le reçu', booking),
            ],
          }
        : {
            subject: 'Your payment is confirmed',
            blocks: [
              paragraph(
                `Your payment of ${amount} for your stay from ${notice.checkIn} to ${notice.checkOut} ` +
                  `was received on ${paidAt}. Your booking is paid.`,
              ),
              paragraph(`Your arrival instructions will be sent to you the day before you arrive.`),
              action('See the booking and the receipt', booking),
            ],
          };
    }

    case 'arrival-instructions': {
      const when = arrivalTime(notice.arrivesAt, notice.timeZone, lang);
      const instructions = notice.instructions;
      return lang === 'fr'
        ? {
            subject: "Vos instructions d'arrivée",
            blocks: [
              paragraph(`Votre séjour commence demain : vous pouvez arriver à partir du ${when}.`),
              ...(instructions
                ? [paragraph(`Les instructions de votre hôte :`), { kind: 'quote', text: instructions } as Block]
                : [
                    paragraph(
                      `Votre hôte n'a pas laissé d'instructions : écrivez-lui dans la conversation de la réservation.`,
                    ),
                  ]),
              action(
                'Mes réservations',
                page('bookings/'),
                `Une fois arrivé, confirmez votre arrivée ; en cas de problème, ouvrez une réclamation`,
              ),
            ],
          }
        : {
            subject: 'Your arrival instructions',
            blocks: [
              paragraph(`Your stay begins tomorrow: you may arrive from ${when}.`),
              ...(instructions
                ? [paragraph(`Your host's instructions:`), { kind: 'quote', text: instructions } as Block]
                : [paragraph(`Your host left no instructions: write to them in the booking's conversation.`)]),
              action(
                'My bookings',
                page('bookings/'),
                `Once there, confirm your arrival; if something is wrong, open a claim`,
              ),
            ],
          };
    }

    case 'administrator-acting': {
      const from = arrivalTime(notice.startedAt, 'UTC', lang);
      const until = arrivalTime(notice.endsAt, 'UTC', lang);
      const reason: Block = { kind: 'quote', text: notice.reason, indented: true };
      return lang === 'fr'
        ? {
            subject: 'Un administrateur d’Akoste agit sur votre compte',
            blocks: [
              paragraph(
                `Un administrateur d’Akoste agit sur votre compte du ${from} jusqu’au ${until}, pour cette raison :`,
              ),
              reason,
              action(
                'Écrire au support',
                page('support/'),
                `Si vous ne vous y attendiez pas, écrivez au support d’Akoste`,
              ),
            ],
          }
        : {
            subject: 'An administrator of Akoste is acting on your account',
            blocks: [
              paragraph(
                `An administrator of Akoste is acting on your account from ${from} until ${until}, for this reason:`,
              ),
              reason,
              action('Write to support', page('support/'), `If you did not expect it, write to Akoste's support`),
            ],
          };
    }

    case 'email-verification':
      return lang === 'fr'
        ? {
            subject: `Votre code Akoste : ${notice.code}`,
            blocks: [
              paragraph(`Voici le code pour confirmer votre adresse e-mail sur Akoste :`),
              { kind: 'code', code: notice.code },
              paragraph(
                `Il est valable quelques minutes. Si vous n'avez rien demandé, ignorez cet e-mail : votre compte reste inchangé.`,
              ),
            ],
          }
        : {
            subject: `Your Akoste code: ${notice.code}`,
            blocks: [
              paragraph(`Here is the code to confirm your email address on Akoste:`),
              { kind: 'code', code: notice.code },
              paragraph(
                `It is valid for a few minutes. If you did not ask for it, ignore this email: your account is unchanged.`,
              ),
            ],
          };

    case 'booking-confirmed': {
      // A stay that owes a payment is booked, not confirmed: the host learns it awaits its payment, until when its nights are held
      // for the traveller, and that they will be told when it is paid or when it lapses (the payment-deadline storm, ADR 165). A
      // free stay is confirmed.
      if (awaitsPayment(notice)) {
        const stay = notice.checkIn && notice.checkOut ? stayDates(notice.checkIn, notice.checkOut, lang) : null;
        const by = notice.dueBy ? deadline(notice.dueBy, notice.timeZone ?? null, lang) : null;
        const within = typeof notice.payWithinMinutes === 'number' ? payWithin(notice.payWithinMinutes, lang) : null;
        return lang === 'fr'
          ? {
              subject: 'Nouvelle réservation – en attente de paiement',
              blocks: [
                paragraph(
                  `Un séjour${stay ? ` ${stay}` : ''} vient d'être réservé dans votre logement. Il n'est pas encore payé : ` +
                    (by
                      ? `le voyageur a jusqu'au ${by}${within ? ` (dans ${within})` : ''} pour le payer.`
                      : within
                        ? `le voyageur a ${within} pour le payer.`
                        : `le voyageur doit encore le payer.`),
                ),
                paragraph(
                  `Ses nuits vous sont retenues jusque-là. Vous n'avez rien à faire pour l'instant : nous vous écrirons dès que ` +
                    `le paiement est reçu, la réservation étant alors confirmée, ou si elle devient caduque faute de paiement.`,
                ),
                action('Voir la réservation', page(hostBookingsPath(notice))),
              ],
            }
          : {
              subject: 'New booking – awaiting payment',
              blocks: [
                paragraph(
                  `A stay${stay ? ` ${stay}` : ''} was just booked at your place. It is not paid yet: ` +
                    (by
                      ? `the traveller has until ${by}${within ? ` (within ${within})` : ''} to pay for it.`
                      : within
                        ? `the traveller has ${within} to pay for it.`
                        : `the traveller still has to pay for it.`),
                ),
                paragraph(
                  `Its nights are held for them until then. There is nothing for you to do for now: we will write to you as soon ` +
                    `as the payment is received, when the booking is confirmed, or if it lapses for want of payment.`,
                ),
                action('See the booking', page(hostBookingsPath(notice))),
              ],
            };
      }
      return lang === 'fr'
        ? {
            subject: 'Nouvelle réservation confirmée',
            blocks: [
              paragraph(`Un séjour vient d'être réservé dans votre logement.`),
              action('Voir la réservation', page(hostBookingsPath(notice))),
            ],
          }
        : {
            subject: 'New booking confirmed',
            blocks: [
              paragraph(`A stay was just booked at your place.`),
              action('See the booking', page(hostBookingsPath(notice))),
            ],
          };
    }

    case 'booking-lapsed':
      return lang === 'fr'
        ? {
            subject: 'Réservation caduque : le séjour n’a pas été payé',
            blocks: [
              paragraph(
                `Le voyageur n'a pas payé son séjour avant l'échéance : la réservation est caduque et ses nuits sont de nouveau ` +
                  `libres dans votre calendrier. Vous n'avez rien à faire.`,
              ),
              action('Voir mes réservations', page(hostBookingsPath(notice))),
            ],
          }
        : {
            subject: 'Booking lapsed: the stay was not paid',
            blocks: [
              paragraph(
                `The traveller did not pay for their stay by the deadline: the booking lapsed and its nights are free again in ` +
                  `your calendar. There is nothing for you to do.`,
              ),
              action('See my bookings', page(hostBookingsPath(notice))),
            ],
          };

    case 'payment-reminder': {
      const booking = page(`bookings/#${encodeURIComponent(notice.bookingId)}`);
      const within = payWithin(notice.payWithinMinutes, lang);
      return lang === 'fr'
        ? {
            subject: `Plus que ${within} pour payer votre séjour`,
            blocks: [
              paragraph(
                `Votre réservation n'est pas encore payée. Payez-la dans les ${within} qui viennent : ` +
                  `sinon elle devient caduque et ses nuits sont libérées pour d'autres voyageurs.`,
              ),
              action('Payer le séjour', booking),
            ],
          }
        : {
            subject: `${within} left to pay for your stay`.replace(/^./, c => c.toUpperCase()),
            blocks: [
              paragraph(
                `Your booking is not paid yet. Pay for it within the next ${within}: ` +
                  `otherwise it lapses and its nights are released to other travellers.`,
              ),
              action('Pay for the stay', booking),
            ],
          };
    }

    case 'booking-requested': {
      const request = page(`request/#${encodeURIComponent(notice.bookingId)}`);
      return lang === 'fr'
        ? {
            subject: 'Une demande de réservation attend votre réponse',
            blocks: [
              paragraph(
                `Un voyageur demande à réserver votre logement. Acceptez ou refusez la demande avant qu'elle n'expire.`,
              ),
              action('Accepter ou refuser', request),
            ],
          }
        : {
            subject: 'A booking request is waiting for you',
            blocks: [
              paragraph(`A traveller asks to book your place. Accept or decline the request before it expires.`),
              action('Accept or decline', request),
            ],
          };
    }

    case 'booking-accepted': {
      const booking = page(`bookings/#${encodeURIComponent(notice.bookingId)}`);
      return lang === 'fr'
        ? {
            subject: 'Votre demande de réservation est acceptée',
            blocks: [
              paragraph(
                `L'hôte a accepté votre demande de réservation. Payez votre séjour pour le confirmer : ` +
                  `sans paiement avant l'échéance indiquée sur votre réservation, elle expire et les nuits sont libérées.`,
              ),
              action('Payer le séjour', booking),
            ],
          }
        : {
            subject: 'Your booking request was accepted',
            blocks: [
              paragraph(
                `The host accepted your booking request. Pay for your stay to confirm it: ` +
                  `if it is not paid by the time shown on your booking, it lapses and the nights are released.`,
              ),
              action('Pay for the stay', booking),
            ],
          };
    }

    case 'booking-declined':
    case 'booking-expired': {
      const declined = notice.kind === 'booking-declined';
      return lang === 'fr'
        ? {
            subject: declined
              ? "Votre demande de réservation n'a pas été acceptée"
              : 'Votre demande de réservation a expiré',
            blocks: [
              paragraph(
                (declined
                  ? `L'hôte n'a pas pu accepter votre demande de réservation.`
                  : `L'hôte n'a pas répondu à votre demande de réservation à temps.`) +
                  ` Vous n'avez rien payé, et ces nuits ne vous sont plus réservées.`,
              ),
              action('Chercher un autre logement', page('')),
            ],
          }
        : {
            subject: declined ? 'Your booking request was not accepted' : 'Your booking request expired',
            blocks: [
              paragraph(
                (declined
                  ? `The host could not accept your booking request.`
                  : `The host did not answer your booking request in time.`) +
                  ` You paid nothing, and these nights are no longer held for you.`,
              ),
              action('Find another place', page('')),
            ],
          };
    }

    case 'booking-cancelled': {
      const days = stayDays(notice.checkIn, notice.checkOut, lang);
      const byHost = notice.by === 'host';
      return lang === 'fr'
        ? {
            subject: 'Votre séjour a été annulé',
            blocks: [
              paragraph(
                `Votre séjour${days ? ` ${days}` : ''} a été annulé ${byHost ? 'par votre hôte' : 'par Akoste'}. ` +
                  (byHost
                    ? `Ce que vous avez payé vous sera remboursé en totalité.`
                    : `Ce qui vous est dû vous sera remboursé.`),
              ),
              action('Voir ma réservation', page(`bookings/#${encodeURIComponent(notice.bookingId)}`)),
            ],
          }
        : {
            subject: 'Your stay was cancelled',
            blocks: [
              paragraph(
                `Your stay${days ? ` ${days}` : ''} was cancelled ${byHost ? 'by your host' : 'by Akoste'}. ` +
                  (byHost ? `What you paid will be refunded in full.` : `What you are owed will be refunded.`),
              ),
              action('See my booking', page(`bookings/#${encodeURIComponent(notice.bookingId)}`)),
            ],
          };
    }

    case 'host-booking-cancelled': {
      const days = stayDays(notice.checkIn, notice.checkOut, lang);
      const byTraveller = notice.by === 'traveller';
      return lang === 'fr'
        ? {
            subject: byTraveller ? 'Un voyageur a annulé son séjour' : 'Un séjour dans votre logement a été annulé',
            blocks: [
              paragraph(
                (byTraveller
                  ? `Le voyageur a annulé son séjour${days ? ` ${days}` : ''}.`
                  : `Akoste a annulé le séjour${days ? ` ${days}` : ''}.`) +
                  ` Ses nuits sont de nouveau libres dans votre calendrier, et le voyageur est remboursé selon les ` +
                  `conditions d'annulation de la réservation. Vous n'avez rien à faire.`,
              ),
              action('Voir mes réservations', page(hostBookingsPath(notice))),
            ],
          }
        : {
            subject: byTraveller ? 'A traveller cancelled their stay' : 'A stay at your place was cancelled',
            blocks: [
              paragraph(
                (byTraveller
                  ? `The traveller cancelled their stay${days ? ` ${days}` : ''}.`
                  : `Akoste cancelled the stay${days ? ` ${days}` : ''}.`) +
                  ` Its nights are free again in your calendar, and the traveller is refunded under the booking's ` +
                  `cancellation policy. There is nothing for you to do.`,
              ),
              action('See my bookings', page(hostBookingsPath(notice))),
            ],
          };
    }

    // A request its traveller withdrew before its host answered (the withdraw-a-request storm): nothing is for the host to do.
    case 'booking-withdrawn': {
      const days = stayDays(notice.checkIn, notice.checkOut, lang);
      return lang === 'fr'
        ? {
            subject: 'Un voyageur a retiré sa demande de réservation',
            blocks: [
              paragraph(
                `Le voyageur a retiré sa demande de réservation${days ? ` ${days}` : ''} avant votre réponse. ` +
                  `Ses nuits sont de nouveau libres dans votre calendrier, et rien n'a été payé. Vous n'avez rien à faire.`,
              ),
              action('Voir mes réservations', page(hostBookingsPath(notice))),
            ],
          }
        : {
            subject: 'A traveller withdrew their booking request',
            blocks: [
              paragraph(
                `The traveller withdrew their booking request${days ? ` ${days}` : ''} before you answered. ` +
                  `Its nights are free again in your calendar, and nothing was paid. There is nothing for you to do.`,
              ),
              action('See my bookings', page(hostBookingsPath(notice))),
            ],
          };
    }

    case 'message': {
      const conversation = page(`messages/#${encodeURIComponent(notice.conversationId)}`);
      return lang === 'fr'
        ? {
            subject: 'Nouveau message sur Akoste',
            blocks: [paragraph(`Vous avez reçu un nouveau message.`), action('Le lire', conversation)],
          }
        : {
            subject: 'New message on Akoste',
            blocks: [paragraph(`You have a new message.`), action('Read it', conversation)],
          };
    }

    case 'team-message': {
      // An account wrote to the team (ADR 153): told to each administrator, read in the team's channel of the messages page.
      const conversation = page(`messages/#inbox-${encodeURIComponent(notice.conversationId)}`);
      return lang === 'fr'
        ? {
            subject: 'Nouveau message à l’équipe Akoste',
            blocks: [paragraph(`Un compte a écrit à l’équipe Akoste.`), action('Le lire', conversation)],
          }
        : {
            subject: 'New message to the Akoste team',
            blocks: [paragraph(`An account wrote to the Akoste team.`), action('Read it', conversation)],
          };
    }

    case 'setting-proposal-decided': {
      const listing = page(`host/#${encodeURIComponent(notice.listingId)}`);
      const label = notice.labels ? notice.labels[lang] : notice.setting;
      if (lang === 'fr') {
        const said =
          notice.outcome === 'accepted'
            ? `a été accepté : il rejoint la liste des cadres sous le nom « ${label} », et votre logement l'a désormais. Les voyageurs peuvent le chercher.`
            : notice.outcome === 'merged'
              ? `correspond à un cadre déjà proposé, « ${label} » : votre logement l'a désormais, et les voyageurs le trouvent par lui.`
              : `n'a pas été retenu. Motif : ${notice.reason ?? ''}`;
        return {
          subject: `Votre proposition de cadre « ${notice.wording} »`,
          blocks: [
            paragraph(`Le cadre « ${notice.wording} » que vous avez proposé pour « ${notice.title} » ${said}`),
            action('Voir le logement', listing),
          ],
        };
      }
      const said =
        notice.outcome === 'accepted'
          ? `was accepted: it joins the list of settings as "${label}", and your place now has it. Travellers can search by it.`
          : notice.outcome === 'merged'
            ? `matches a setting already on the list, "${label}": your place now has it, and travellers find it by it.`
            : `was not kept. Reason: ${notice.reason ?? ''}`;
      return {
        subject: `Your proposed setting "${notice.wording}"`,
        blocks: [
          paragraph(`The setting "${notice.wording}" you proposed for "${notice.title}" ${said}`),
          action('See the place', listing),
        ],
      };
    }

    case 'monthly-donation-interrupted': {
      const amount = money(notice.amount, 'EUR', lang);
      return lang === 'fr'
        ? {
            subject: 'Votre don mensuel s’est interrompu',
            blocks: [
              paragraph(
                `Le prestataire de paiement n'a pas pu prélever votre don mensuel de ${amount} et a cessé de réessayer : ` +
                  `il ne sera plus prélevé. Les mois déjà donnés restent acquis à Akoste. Merci pour votre soutien.`,
              ),
              action(
                'Reprendre un don mensuel',
                page('donate/'),
                'Si vous le souhaitez, vous pouvez en reprendre un :',
              ),
            ],
          }
        : {
            subject: 'Your monthly donation stopped',
            blocks: [
              paragraph(
                `The payment provider could not take your monthly donation of ${amount} and stopped trying: ` +
                  `it will no longer be taken. The months you already gave stay with Akoste. Thank you for your support.`,
              ),
              action('Start a monthly donation again', page('donate/'), 'If you wish, you can start a new one:'),
            ],
          };
    }

    case 'deposit-hold-failed': {
      const amount = money(notice.amount, notice.currency, lang);
      const booking = page(`bookings/#${encodeURIComponent(notice.bookingId)}`);
      if (notice.side === 'traveller') {
        return lang === 'fr'
          ? {
              subject: 'La caution de votre événement n’a pas pu être bloquée',
              blocks: [
                paragraph(
                  `Le prestataire de paiement n’a pas pu bloquer la caution de ${amount} sur votre carte, la veille de votre ` +
                    `événement. Faites vérifier une autre carte, puis redemandez le blocage depuis votre réservation ; l’hôte en est prévenu.`,
                ),
                action('Voir ma réservation', booking),
              ],
            }
          : {
              subject: 'The deposit for your event could not be held',
              blocks: [
                paragraph(
                  `The payment provider could not hold the deposit of ${amount} on your card, the day before your event. Have ` +
                    `another card verified, then ask for the hold again from your booking; the host has been told.`,
                ),
                action('See my booking', booking),
              ],
            };
      }
      return lang === 'fr'
        ? {
            subject: 'La caution d’un événement n’a pas pu être bloquée',
            blocks: [
              paragraph(
                `Le prestataire de paiement n’a pas pu bloquer la caution de ${amount} sur la carte du voyageur, la veille de ` +
                  `l’événement. Le voyageur peut faire vérifier une autre carte ; vous pouvez aussi annuler, ou garder l’événement sans caution.`,
              ),
              action('Voir la réservation', page(hostBookingsPath(notice))),
            ],
          }
        : {
            subject: 'The deposit for an event could not be held',
            blocks: [
              paragraph(
                `The payment provider could not hold the deposit of ${amount} on the traveller's card, the day before the event. ` +
                  `The traveller may have another card verified; you may also cancel, or keep the event without a deposit.`,
              ),
              action('See the booking', page(hostBookingsPath(notice))),
            ],
          };
    }

    case 'telling-given-up': {
      const what = {
        reservation: ['la réservation', 'the booking'],
        change: ['le changement de dates de la réservation', 'the change of dates of the booking'],
        cancellation: ['l’annulation de la réservation', 'the cancellation of the booking'],
      }[notice.subject];
      const booking = notice.bookingId.slice(0, 8);
      return lang === 'fr'
        ? {
            subject: 'Une réservation n’a pas pu être transmise à votre gestionnaire de canaux',
            blocks: [
              paragraph(
                `Akoste n’a pas pu transmettre ${what[0]} ${booking} à votre gestionnaire de canaux : il a réessayé pendant ` +
                  `trois jours, puis a abandonné. Faites-le à la main dans votre gestionnaire de canaux, pour que la chambre ` +
                  `ne soit pas vendue deux fois.`,
              ),
              action('Voir la connexion', page('hotels/')),
            ],
          }
        : {
            subject: 'A booking could not be passed on to your channel manager',
            blocks: [
              paragraph(
                `Akoste could not pass ${what[1]} ${booking} on to your channel manager: it tried again for three days, then ` +
                  `gave up. Do it by hand in your channel manager, so that the room is not sold twice.`,
              ),
              action('See the connection', page('hotels/')),
            ],
          };
    }

    case 'feature-reservation-ending': {
      const day = new Date(notice.until).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
        dateStyle: 'long',
        timeZone: 'UTC',
      });
      return lang === 'fr'
        ? {
            subject: `Votre réservation de « ${notice.description} » se termine le ${day}`,
            blocks: [
              paragraph(
                `La fonctionnalité « ${notice.description} » vous est réservée jusqu’au ${day}. À cette date, elle sera ` +
                  `ouverte à toute la communauté Akoste. Pour prolonger votre réservation, écrivez-nous avant cette date.`,
              ),
              action('Voir mes réservations', page('features/#mine')),
            ],
          }
        : {
            subject: `Your reservation of “${notice.description}” ends on ${day}`,
            blocks: [
              paragraph(
                `The feature “${notice.description}” is reserved to you until ${day}. On that day, it opens to the whole ` +
                  `Akoste community. To extend your reservation, write to us before then.`,
              ),
              action('See my reservations', page('features/#mine')),
            ],
          };
    }

    case 'invoice-awaiting-host': {
      const details = page('host/#invoicing');
      return lang === 'fr'
        ? {
            subject: 'Un voyageur attend sa facture',
            blocks: [
              paragraph(
                `Un voyageur a demandé la facture de son séjour. Elle est émise à votre nom, et attend vos coordonnées de facturation ` +
                  `(un nom, une adresse et la mention de TVA) : dès que vous les aurez renseignées, elle sera émise et le voyageur prévenu.`,
              ),
              action('Renseigner mes coordonnées de facturation', details),
            ],
          }
        : {
            subject: 'A traveller is waiting for their invoice',
            blocks: [
              paragraph(
                `A traveller asked for the invoice of their stay. It is issued in your name, and waits for your invoicing details ` +
                  `(a name, an address and the VAT mention): as soon as you give them, it is issued and the traveller is told.`,
              ),
              action('Give my invoicing details', details),
            ],
          };
    }

    case 'invoice-issued': {
      const invoice = page(`invoice/?booking=${encodeURIComponent(notice.bookingId)}`);
      return lang === 'fr'
        ? {
            subject: `Votre facture ${notice.number} est prête`,
            blocks: [
              paragraph(
                `La facture n° ${notice.number} de votre séjour a été émise par votre hôte. Vous pouvez l'afficher, l'imprimer ` +
                  `ou l'enregistrer en PDF.`,
              ),
              action('Voir ma facture', invoice),
            ],
          }
        : {
            subject: `Your invoice ${notice.number} is ready`,
            blocks: [
              paragraph(
                `Invoice ${notice.number} for your stay was issued by your host. You can view it, print it or save it as a PDF.`,
              ),
              action('See my invoice', invoice),
            ],
          };
    }

    case 'trip-invitation': {
      // Who invited, the trip, and the link that joins it; the temporary password, for an account that has none of its own (ADR 237).
      const who = notice.invitedByName || (lang === 'fr' ? 'Un membre du voyage' : 'A member of the trip');
      const until = notice.expiresAt ? deadline(notice.expiresAt, null, lang) : null;
      const password = notice.temporaryPassword;
      return lang === 'fr'
        ? {
            subject: `${who} vous invite au voyage « ${notice.tripName} »`,
            blocks: [
              paragraph(`${who} vous invite à préparer le voyage « ${notice.tripName} » ensemble sur Akoste.`),
              ...(password
                ? [
                    paragraph(
                      `Un compte a été créé pour cette adresse. Votre mot de passe temporaire : ${password}` +
                        (until ? ` (valable jusqu'au ${until})` : '') +
                        `. À la première connexion, vous choisirez le vôtre.`,
                    ),
                  ]
                : []),
              action('Rejoindre le voyage', notice.invitationUrl),
              paragraph(
                password
                  ? `Si vous ne connaissez pas cette personne, ignorez cet e-mail : le mot de passe temporaire cessera de fonctionner.`
                  : `Connectez-vous avec votre compte Akoste habituel pour rejoindre le voyage.`,
              ),
            ],
          }
        : {
            subject: `${who} invites you to the trip “${notice.tripName}”`,
            blocks: [
              paragraph(`${who} invites you to plan the trip “${notice.tripName}” together on Akoste.`),
              ...(password
                ? [
                    paragraph(
                      `An account was made for this address. Your temporary password: ${password}` +
                        (until ? ` (it works until ${until})` : '') +
                        `. When you first sign in, you will choose your own.`,
                    ),
                  ]
                : []),
              action('Join the trip', notice.invitationUrl),
              paragraph(
                password
                  ? `If you do not know this person, ignore this email: the temporary password will stop working.`
                  : `Sign in with your usual Akoste account to join the trip.`,
              ),
            ],
          };
    }

    case 'password-reset': {
      // The token is in the fragment: it never reaches a server's logs, nor a page's referrer (ADR 128).
      const link = `${page('reset/')}#account=${encodeURIComponent(notice.accountId)}&token=${encodeURIComponent(notice.token)}`;
      return lang === 'fr'
        ? {
            subject: 'Choisir un nouveau mot de passe',
            blocks: [
              paragraph(`Un nouveau mot de passe a été demandé pour votre compte Akoste.`),
              action('Choisir un nouveau mot de passe', link),
              paragraph(
                `Ce lien est valable une demi-heure et ne sert qu'une fois. Si vous n'avez rien demandé, ignorez cet e-mail : ` +
                  `votre mot de passe reste inchangé.`,
              ),
            ],
          }
        : {
            subject: 'Choose a new password',
            blocks: [
              paragraph(`A new password was asked for your Akoste account.`),
              action('Choose a new password', link),
              paragraph(
                `This link works for half an hour, and once. If you did not ask for it, ignore this email: ` +
                  `your password is unchanged.`,
              ),
            ],
          };
    }

    case 'welcome': {
      // Simply how Akoste works (ADR 145): what the home page says, in a few lines, then the passport and the search.
      const [y, m, d] = notice.on.split('-').map(Number);
      const on = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      return lang === 'fr'
        ? {
            subject: 'Bienvenue sur Akoste',
            blocks: [
              paragraph(
                `Votre adresse e-mail est vérifiée : votre passeport Akoste a reçu son tampon de bienvenue, daté du ${on}. ` +
                  `Les hôtes à qui vous demanderez un séjour le verront.`,
              ),
              stamp('Bienvenue', on),
              paragraph(
                'Akoste, ce sont des séjours chez l’habitant sans commission : ni pour vous, ni pour l’hôte. ' +
                  'Le prix affiché est le prix payé, et la part de la plateforme est écrite. Elle vaut zéro.',
              ),
              paragraph('Pour voyager :'),
              paragraph(
                '1. Cherchez une ville, vos dates et vos voyageurs ; chaque résultat montre le total du séjour.',
              ),
              paragraph('2. Demandez un devis : le prix et les conditions sont figés trente minutes.'),
              paragraph(
                '3. Réservez : selon le logement, c’est confirmé tout de suite ou l’hôte accepte votre demande.',
              ),
              paragraph('Chaque séjour terminé ajoute un tampon à votre passeport.'),
              paragraph(
                'Pour héberger : décrivez votre logement, fixez vos prix et vos dates, puis recevez vos voyageurs. ' +
                  'Vous gardez tout ce qu’ils paient.',
              ),
              paragraph(
                'Vous pouvez tout faire sur le site, ou en le demandant à votre assistant (ChatGPT, Claude…), qui ne réserve ' +
                  'ni ne publie jamais sans votre accord.',
              ),
              action(
                'Compléter mon passeport',
                page('passport/'),
                'Présentez-vous aux hôtes, en choisissant ce qu’ils voient',
              ),
            ],
          }
        : {
            subject: 'Welcome to Akoste',
            blocks: [
              paragraph(
                `Your email address is verified: your Akoste passport has its welcome stamp, dated ${on}. ` +
                  `The hosts you ask to stay with will see it.`,
              ),
              stamp('Welcome', on),
              paragraph(
                'Akoste is stays in people’s homes with no commission, neither for you nor for the host. ' +
                  'The price you see is the price you pay, and the platform’s share is written down. It is zero.',
              ),
              paragraph('To travel:'),
              paragraph('1. Search a city, your dates and your party; each result shows the total of the stay.'),
              paragraph('2. Ask for a quote: the price and the conditions hold for thirty minutes.'),
              paragraph('3. Book: depending on the place, it is confirmed at once or the host accepts your request.'),
              paragraph('Each stay you complete adds a stamp to your passport.'),
              paragraph(
                'To host: describe your place, set your prices and dates, then welcome your guests. ' +
                  'You keep everything they pay.',
              ),
              paragraph(
                'You can do everything on the site, or by asking your assistant (ChatGPT, Claude…), which never books ' +
                  'or publishes without your approval.',
              ),
              action('Complete my passport', page('passport/'), 'Introduce yourself to hosts, choosing what they see'),
            ],
          };
    }

    // A moderation decision, a suspension or a reinstatement (ADR 154): the words are ModerationNoticeWords', the administrator's
    // note quoted as the statement of reasons.
    case 'moderation-decided':
    case 'account-suspended':
    case 'account-reinstated':
    case 'listing-reinstated': {
      const words =
        notice.kind === 'moderation-decided'
          ? moderationDecidedWords(notice, lang)
          : notice.kind === 'listing-reinstated'
            ? listingReinstatedWords(notice, lang)
            : accountSuspensionWords(notice, lang);
      return {
        subject: words.title,
        blocks: [
          ...words.paragraphs.map(paragraph),
          ...(words.quote !== null ? [{ kind: 'quote', text: words.quote, indented: true } as Block] : []),
          ...words.after.map(paragraph),
          action(words.action.label, page(words.action.path)),
        ],
      };
    }

    case 'terms-announced': {
      // A new version announced before it takes effect (terms, article 4.2): which one, from when, and where to read it.
      const day = new Date(notice.effectiveAt).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      return lang === 'fr'
        ? {
            subject: `Nouvelles conditions d’utilisation : version ${notice.termsVersion}`,
            blocks: [
              paragraph(
                `Akoste publie une nouvelle version de ses conditions d’utilisation, la version ${notice.termsVersion}. ` +
                  `Elle s’appliquera à partir du ${day} ; d’ici là, la version en vigueur continue de s’appliquer.`,
              ),
              paragraph(
                'Pour réserver ou publier une annonce après cette date, vous l’accepterez depuis votre compte. ' +
                  'Si vous la refusez, vous pouvez fermer votre compte avant cette date, sans frais.',
              ),
              action('Lire les conditions', page('terms/')),
            ],
          }
        : {
            subject: `New terms of use: version ${notice.termsVersion}`,
            blocks: [
              paragraph(
                `Akoste is publishing a new version of its terms of use, version ${notice.termsVersion}. ` +
                  `It takes effect on ${day}; until then, the version in force still applies.`,
              ),
              paragraph(
                'To book or publish a listing after that date, you will accept it from your account. ' +
                  'If you refuse it, you may close your account before that date, free of charge.',
              ),
              action('Read the terms', page('terms/')),
            ],
          };
    }

    case 'email-changed': {
      const at = arrivalTime(notice.at, 'UTC', lang);
      const to = masked(notice.email);
      return lang === 'fr'
        ? {
            subject: 'L’adresse email de votre compte a été changée',
            blocks: [
              paragraph(
                `L’adresse email de votre compte Akoste a été changée le ${at}, pour ${to}. ` +
                  `Ce message est envoyé à l’ancienne adresse. Toutes les sessions ouvertes avant ont été déconnectées.`,
              ),
              action(
                'Écrire au support',
                page('support/'),
                `Si ce n'est pas vous, écrivez tout de suite au support d’Akoste depuis cette adresse`,
              ),
            ],
          }
        : {
            subject: 'The email of your account was changed',
            blocks: [
              paragraph(
                `The email address of your Akoste account was changed on ${at}, to ${to}. ` +
                  `This message is sent to the old address. Every session opened before was signed out.`,
              ),
              action(
                'Write to support',
                page('support/'),
                `If it was not you, write to Akoste's support at once from this address`,
              ),
            ],
          };
    }

    case 'password-changed': {
      const at = arrivalTime(notice.at, 'UTC', lang);
      return lang === 'fr'
        ? {
            subject: 'Votre mot de passe a été changé',
            blocks: [
              paragraph(
                `Le mot de passe de votre compte Akoste a été changé le ${at}. ` +
                  `Toutes les sessions ouvertes avant ont été déconnectées.`,
              ),
              action(
                'Écrire au support',
                page('support/'),
                `Si ce n'est pas vous, demandez tout de suite un nouveau mot de passe, puis écrivez au support d’Akoste`,
              ),
            ],
          }
        : {
            subject: 'Your password was changed',
            blocks: [
              paragraph(
                `The password of your Akoste account was changed on ${at}. ` +
                  `Every session opened before was signed out.`,
              ),
              action(
                'Write to support',
                page('support/'),
                `If it was not you, ask for a new password at once, then write to Akoste's support`,
              ),
            ],
          };
    }

    // A refund made after the host's payout (ADR 161): the host hears why their next payouts are lower.
    // Told in the inbox and on the devices only (ADR 241): the services send it no email, and these words are never sent.
    case 'guide-voiced':
      return lang === 'fr'
        ? {
            subject: `La voix du guide « ${notice.title} » est prête`,
            blocks: [action('Écouter le guide', notice.guideUrl)],
          }
        : {
            subject: `The voice of the guide “${notice.title}” is ready`,
            blocks: [action('Listen to the guide', notice.guideUrl)],
          };

    // A reminder before a visit (the storm visit-reminder-push): told on the devices only, these words are never sent.
    case 'visit-reminder':
      return lang === 'fr'
        ? { subject: `${notice.title} à ${notice.time}`, blocks: [action('Voir la journée', notice.tripUrl)] }
        : { subject: `${notice.title} at ${notice.time}`, blocks: [action('See the day', notice.tripUrl)] };

    case 'host-debt-incurred': {
      const amount = money(notice.amount, notice.currency, lang);
      const owed = money(notice.owed, notice.currency, lang);
      return lang === 'fr'
        ? {
            subject: 'Un remboursement sera retenu sur vos prochains reversements',
            blocks: [
              paragraph(
                `Un remboursement de ${amount} a été accordé au voyageur d’une réservation que vous aviez déjà reçue en ` +
                  `versement. Akoste l’a payé au voyageur : il sera retenu sur vos prochains reversements. Vous devez ` +
                  `${owed} en tout.`,
              ),
              action('Voir mes reversements', page('host/payouts/')),
            ],
          }
        : {
            subject: 'A refund will be deducted from your next payouts',
            blocks: [
              paragraph(
                `A refund of ${amount} was granted to the traveller of a booking you had already been paid out for. ` +
                  `Akoste paid it to the traveller: it will be deducted from your next payouts. You owe ${owed} in all.`,
              ),
              action('See my payouts', page('host/payouts/')),
            ],
          };
    }

    case 'bank-details-changed': {
      const at = arrivalTime(notice.at, 'UTC', lang);
      return lang === 'fr'
        ? {
            subject: 'Votre IBAN a été changé',
            blocks: [
              paragraph(
                `L'IBAN sur lequel les voyageurs vous paient par virement a été changé le ${at}. ` +
                  `Le nouvel IBAN se termine par ${notice.ibanEnding}.`,
              ),
              action(
                'Écrire au support',
                page('support/'),
                `Si ce n'est pas vous, changez tout de suite votre mot de passe, puis écrivez au support d’Akoste avant que des voyageurs vous paient`,
              ),
            ],
          }
        : {
            subject: 'Your IBAN was changed',
            blocks: [
              paragraph(
                `The IBAN travellers pay you on by transfer was changed on ${at}. ` +
                  `The new IBAN ends in ${notice.ibanEnding}.`,
              ),
              action(
                'Write to support',
                page('support/'),
                `If it was not you, change your password at once, then write to Akoste's support before travellers pay you`,
              ),
            ],
          };
    }

    case 'calendar-conflict':
      return lang === 'fr'
        ? {
            subject: 'Conflit de calendrier sur une réservation',
            blocks: [
              paragraph(
                `Un calendrier lié à votre logement bloque des nuits déjà réservées sur Akoste, ` +
                  `du ${notice.from} au ${notice.to}. Vérifiez votre calendrier pour éviter une double réservation.`,
              ),
              {
                kind: 'action',
                label: 'Voir la réservation',
                url: page(hostBookingsPath(notice)),
                reference: { label: 'Calendrier en cause', url: notice.url },
              },
            ],
          }
        : {
            subject: 'Calendar conflict with a booking',
            blocks: [
              paragraph(
                `A calendar linked to your place blocks nights already booked on Akoste, ` +
                  `from ${notice.from} to ${notice.to}. Check your calendar to avoid a double booking.`,
              ),
              {
                kind: 'action',
                label: 'See the booking',
                url: page(hostBookingsPath(notice)),
                reference: { label: 'Calendar involved', url: notice.url },
              },
            ],
          };

    // An outside calendar that stopped answering, or answers again (the calendar-sync-health storm): what failed, in words the host can
    // act on, and where its calendars are on the site, with the calendar's address beside it.
    case 'outside-calendar-stopped': {
      const since = notice.lastAnsweredAt ? arrivalTime(notice.lastAnsweredAt, 'UTC', lang) : null;
      const listing = page(`host/#${encodeURIComponent(notice.listingId)}`);
      return lang === 'fr'
        ? {
            subject: 'Un calendrier lié à votre logement ne répond plus',
            blocks: [
              paragraph(
                (since
                  ? `Un calendrier que suit votre logement ne répond plus depuis le ${since}. `
                  : `Un calendrier que suit votre logement n'a jamais répondu depuis que vous l'avez lié. `) +
                  (notice.reason === 'notACalendar'
                    ? `Son adresse répond, mais pas avec un fichier de calendrier (iCalendar) : elle a peut-être changé. Copiez de nouveau l'adresse d'export du calendrier sur l'autre site, puis remplacez-la sur Akoste. `
                    : `Son adresse ne répond pas, ou répond par une erreur : vérifiez sur l'autre site que le calendrier existe encore et que son adresse d'export n'a pas changé. `) +
                  `Tant qu'il ne répond pas, les nuits réservées sur l'autre site ne sont plus bloquées ici : pensez à passer l'annonce en réservation sur demande.`,
              ),
              {
                kind: 'action',
                label: 'Voir mes calendriers',
                url: listing,
                reference: { label: 'Calendrier en cause', url: notice.url },
              },
            ],
          }
        : {
            subject: 'A calendar linked to your place stopped answering',
            blocks: [
              paragraph(
                (since
                  ? `A calendar your place follows has not answered since ${since}. `
                  : `A calendar your place follows has never answered since you linked it. `) +
                  (notice.reason === 'notACalendar'
                    ? `Its address answers, but not with a calendar file (iCalendar): it may have changed. Copy the calendar's export address again on the other site, then replace it on Akoste. `
                    : `Its address does not answer, or answers with an error: check on the other site that the calendar still exists and that its export address has not changed. `) +
                  `While it does not answer, nights booked on the other site are no longer blocked here: consider taking bookings on request.`,
              ),
              {
                kind: 'action',
                label: 'See my calendars',
                url: listing,
                reference: { label: 'Calendar involved', url: notice.url },
              },
            ],
          };
    }

    case 'outside-calendar-answering': {
      const at = notice.lastAnsweredAt ? arrivalTime(notice.lastAnsweredAt, 'UTC', lang) : null;
      const listing = page(`host/#${encodeURIComponent(notice.listingId)}`);
      return lang === 'fr'
        ? {
            subject: 'Un calendrier lié à votre logement répond de nouveau',
            blocks: [
              paragraph(
                `Le calendrier que suit votre logement répond de nouveau${at ? ` depuis le ${at}` : ''} : ` +
                  `les nuits réservées sur l'autre site sont de nouveau bloquées ici.`,
              ),
              {
                kind: 'action',
                label: 'Voir mes calendriers',
                url: listing,
                reference: { label: 'Calendrier en cause', url: notice.url },
              },
            ],
          }
        : {
            subject: 'A calendar linked to your place answers again',
            blocks: [
              paragraph(
                `The calendar your place follows answers again${at ? ` since ${at}` : ''}: ` +
                  `nights booked on the other site are blocked here again.`,
              ),
              {
                kind: 'action',
                label: 'See my calendars',
                url: listing,
                reference: { label: 'Calendar involved', url: notice.url },
              },
            ],
          };
    }
  }
}

/** The plain text: a greeting, each block a paragraph, a link as its label and its address, and the signature. */
function textOf({ blocks }: NoticeContent, lang: Lang): string {
  const colon = lang === 'fr' ? '\u00A0: ' : ': ';
  const said = blocks.map(block => {
    switch (block.kind) {
      case 'paragraph':
        return block.text;
      case 'code':
        return `    ${block.code}`;
      case 'quote':
        return block.indented ? `    ${block.text}` : block.text;
      case 'stamp':
        return `    ✦ ${[block.words, 'Akoste', block.day].map(part => part.toLocaleUpperCase(lang)).join(' · ')} ✦`;
      case 'action':
        return (
          (block.reference ? `${block.reference.label}${colon}${block.reference.url}\n` : '') +
          `${block.sentence ?? block.label}${colon}${block.url}`
        );
    }
  });
  const signature =
    lang === 'fr'
      ? '\n\n—\nAkoste\nCet e-mail vous est envoyé par Akoste.'
      : '\n\n—\nAkoste\nThis email was sent by Akoste.';
  return `${lang === 'fr' ? 'Bonjour,' : 'Hello,'}\n\n${said.join('\n\n')}${signature}`;
}

/** Text written by a person or carried by a notice, made safe to stand in HTML: never read as markup. */
const escape = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** The site's colours and type (`web/static/home.css`), written inline: an email client keeps no stylesheet of its own. */
const COLOURS = {
  background: '#f3efe6',
  surface: '#ffffff',
  ink: '#0b2433',
  muted: '#3d5562',
  line: '#e2dccf',
  teal: '#1b4a61',
  tealInk: '#0b2433',
  tealSoft: '#ddebec',
  stampInk: '#7a5600',
} as const;
const BODY_FONT = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const DISPLAY_FONT = "'Fraunces', Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * The HTML: one card on the site's background, the logo and the name above it, the subject as its title, the blocks, and the
 * signature below it — tables and inline styles, which every client reads; the first paragraph is the preview a mailbox shows.
 */
function htmlOf(
  { subject, blocks }: NoticeContent,
  lang: Lang,
  root: string,
  home: string,
  stampImage?: string,
  lead?: string,
): string {
  const c = COLOURS;
  const text = `margin:0 0 16px;font-family:${BODY_FONT};font-size:15px;line-height:1.6;color:${c.ink};`;
  const first = blocks.find(block => block.kind === 'paragraph');
  const preview = lead ?? (first && first.kind === 'paragraph' ? first.text : subject);
  const body = blocks
    .map(block => {
      switch (block.kind) {
        case 'paragraph':
          return `<p style="${text}">${escape(block.text)}</p>`;
        case 'code':
          return (
            `<p style="margin:4px 0 20px;padding:18px 4px 18px 12px;background:${c.tealSoft};border-radius:14px;text-align:center;` +
            `font-family:${DISPLAY_FONT};font-size:30px;font-weight:800;letter-spacing:8px;color:${c.tealInk};">${escape(block.code)}</p>`
          );
        case 'quote':
          return (
            `<p style="margin:0 0 20px;padding:14px 16px;background:${c.background};border-left:4px solid ${c.teal};` +
            `border-radius:4px 12px 12px 4px;font-family:${BODY_FONT};font-size:15px;line-height:1.6;color:${c.ink};` +
            `white-space:pre-wrap;">${escape(block.text)}</p>`
          );
        case 'stamp': {
          const said = escape([block.words, 'Akoste', block.day].join(', '));
          if (stampImage)
            return (
              `<p style="margin:4px 0 20px;text-align:center;">` +
              `<img src="${escape(stampImage)}" width="180" height="180" alt="${said}" ` +
              `style="display:inline-block;width:180px;height:180px;border:0;"></p>`
            );
          const ink = c.stampInk;
          const up = (part: string) => escape(part.toLocaleUpperCase(lang));
          const line = (size: number, spacing: number, weight: number, content: string, extra = '') =>
            `<div style="font-family:${DISPLAY_FONT};font-size:${size}px;line-height:1.2;font-weight:${weight};` +
            `letter-spacing:${spacing}px;color:${ink};${extra}">${content}</div>`;
          return (
            `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:8px auto 24px;">` +
            `<tr><td role="img" aria-label="${said}" align="center" ` +
            `style="width:150px;height:150px;border:4px double ${ink};border-radius:50%;text-align:center;vertical-align:middle;">` +
            line(15, 3, 800, up(block.words)) +
            line(18, 0, 700, '∩', 'margin:2px 0;') +
            `<div style="display:inline-block;margin:2px 0 6px;padding:3px 8px;background:${ink};border-radius:2px;` +
            `font-family:${DISPLAY_FONT};font-size:11px;line-height:1.3;font-weight:800;letter-spacing:1px;color:#ffffff;">` +
            `${up(block.day)}</div>` +
            line(9, 3, 700, '✦ AKOSTE ✦') +
            `</td></tr></table>`
          );
        }
        case 'action':
          return (
            (block.sentence ? `<p style="${text}">${escape(block.sentence)}.</p>` : '') +
            `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px;"><tr>` +
            `<td style="border-radius:999px;background:${c.teal};">` +
            `<a href="${escape(block.url)}" style="display:inline-block;padding:13px 26px;font-family:${DISPLAY_FONT};` +
            `font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${escape(block.label)}</a>` +
            `</td></tr></table>` +
            (block.reference
              ? `<p style="margin:0 0 16px;font-family:${BODY_FONT};font-size:13px;line-height:1.5;color:${c.muted};">` +
                `${escape(block.reference.label)}${lang === 'fr' ? '\u00A0: ' : ': '}` +
                `<a href="${escape(block.reference.url)}" style="color:${c.teal};word-break:break-all;">${escape(block.reference.url)}</a></p>`
              : '')
          );
      }
    })
    .join('');
  const greeting = lang === 'fr' ? 'Bonjour,' : 'Hello,';
  const footer =
    lang === 'fr'
      ? 'Cet e-mail vous est envoyé par Akoste, la plateforme de location sans commission.'
      : 'This email was sent by Akoste, the rental platform that takes no commission.';
  return (
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">` +
    `<title>${escape(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:${c.background};">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escape(preview)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.background};">` +
    `<tr><td align="center" style="padding:32px 16px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">` +
    `<tr><td style="padding:0 4px 20px;">` +
    `<a href="${escape(home)}" style="text-decoration:none;">` +
    `<img src="${escape(root)}/brand/akoste-icon-150.png" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:7px;">` +
    `<span style="vertical-align:middle;padding-left:10px;font-family:${DISPLAY_FONT};font-size:20px;font-weight:800;color:${c.ink};">Akoste</span>` +
    `</a></td></tr>` +
    `<tr><td style="background:${c.surface};border:1px solid ${c.line};border-radius:18px;padding:32px 28px 16px;">` +
    `<h1 style="margin:0 0 20px;font-family:${DISPLAY_FONT};font-size:22px;line-height:1.3;font-weight:800;color:${c.ink};">${escape(subject)}</h1>` +
    `<p style="${text}">${greeting}</p>` +
    body +
    `</td></tr>` +
    `<tr><td style="padding:20px 4px 0;font-family:${BODY_FONT};font-size:12px;line-height:1.5;color:${c.muted};">` +
    `${footer}<br><a href="${escape(home)}" style="color:${c.muted};">${escape(home.replace(/^https?:\/\//, ''))}</a>` +
    `</td></tr></table></td></tr></table></body></html>`
  );
}

/**
 * How long a traveller has to pay, said in words (the payment-deadline storm): minutes under an hour, then hours, rounded to the
 * nearest; one minute at least.
 */
/**
 * A stay's days as a notice says them, « du 3 mars au 5 mars 2027 » or "from 3 March to 5 March 2027", from its first night and day of
 * departure (YYYY-MM-DD); null when a notice owed before them has none.
 */
export function stayDays(checkIn: string | undefined, checkOut: string | undefined, lang: string): string | null {
  if (!checkIn || !checkOut) return null;
  const fr = lang.toLowerCase().startsWith('fr');
  const day = (on: string, year: boolean) => {
    const [y, m, d] = on.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      ...(year ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  };
  return fr
    ? `du ${day(checkIn, false)} au ${day(checkOut, true)}`
    : `from ${day(checkIn, false)} to ${day(checkOut, true)}`;
}

export function payWithin(minutes: number, lang: string): string {
  const fr = lang.toLowerCase().startsWith('fr');
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return fr ? `${m} minute${m > 1 ? 's' : ''}` : `${m} minute${m > 1 ? 's' : ''}`;
  const h = Math.round(m / 60);
  return fr ? `${h} heure${h > 1 ? 's' : ''}` : `${h} hour${h > 1 ? 's' : ''}`;
}

/**
 * A stay's dates as its host reads them, its first night to its day of departure (YYYY-MM-DD, calendar days): « du 18 au 21 décembre
 * 2026 », "from 18 to 21 December 2026"; the month and the year said once where they are the same.
 */
export function stayDates(checkIn: string, checkOut: string, lang: string): string {
  const fr = lang.toLowerCase().startsWith('fr');
  const day = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(fr ? 'fr-FR' : 'en-GB', { timeZone: 'UTC', ...options }).format(
      new Date(`${date}T00:00:00Z`),
    );
  if (
    Number.isNaN(new Date(`${checkIn}T00:00:00Z`).getTime()) ||
    Number.isNaN(new Date(`${checkOut}T00:00:00Z`).getTime())
  )
    return fr ? `du ${checkIn} au ${checkOut}` : `from ${checkIn} to ${checkOut}`;
  const last = day(checkOut, { day: 'numeric', month: 'long', year: 'numeric' });
  const sameYear = checkIn.slice(0, 4) === checkOut.slice(0, 4);
  const sameMonth = sameYear && checkIn.slice(0, 7) === checkOut.slice(0, 7);
  const first = day(
    checkIn,
    sameMonth
      ? { day: 'numeric' }
      : sameYear
        ? { day: 'numeric', month: 'long' }
        : { day: 'numeric', month: 'long', year: 'numeric' },
  );
  return fr ? `du ${first} au ${last}` : `from ${first} to ${last}`;
}

/**
 * The moment a payment is due by, as its host reads it: the day and the hour in the listing's time zone, named, or in UTC when the
 * zone is not known (ADR 165).
 */
export function deadline(dueBy: string, timeZone: string | null, lang: string): string | null {
  if (Number.isNaN(new Date(dueBy).getTime())) return null;
  return arrivalTime(dueBy, timeZone ?? 'UTC', languageOf(lang));
}

/** When the traveller may arrive, told in the listing's time zone, or when a session acting on an account starts and ends, in UTC: the day and the hour, and the zone's name. */
function arrivalTime(arrivesAt: string, timeZone: string, lang: Lang): string {
  const at = new Date(arrivesAt);
  const parts = new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
  return `${parts} (${timeZone})`;
}

/** An address told only in part, as the old one reads the new: its first letter and its domain, `j•••@example.com` (ADR 155). */
function masked(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '•••';
  return `${email[0]}•••${email.slice(at)}`;
}

/** An amount in the minor unit of its currency, written as the reader writes money: 32000 EUR is « 320,00 € » in French. */
function money(amount: number, currency: string, lang: Lang): string {
  const format = new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { style: 'currency', currency });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(amount / 10 ** digits);
}

/** Who a notice is for: the account the email goes to (a verification's address is the notice's own, the one to verify). */
/**
 * The kinds told in the inbox and on the devices only, never by email (ADR 241): the notice services accept them without sending,
 * so that they are pushed once accepted.
 */
const NOT_EMAILED = new Set<string>(['guide-voiced', 'visit-reminder']);

/** Whether a notice is sent by email; one that is not is accepted at once, then pushed. */
export function emailed(notice: Pick<NoticeToSend, 'kind'>): boolean {
  return !NOT_EMAILED.has(notice.kind);
}

export function recipientOf(notice: NoticeToSend): { accountId: string; address?: string } {
  switch (notice.kind) {
    case 'email-verification':
      return { accountId: notice.accountId, address: notice.email };
    // The change of an email is told to the address it left, where its owner still reads if it was not theirs (ADR 155).
    case 'email-changed':
      return { accountId: notice.accountId, address: notice.previousEmail };
    case 'password-reset':
    case 'trip-invitation':
    case 'password-changed':
    case 'bank-details-changed':
    case 'host-debt-incurred':
    case 'monthly-donation-interrupted':
    case 'welcome':
    case 'terms-announced':
    case 'moderation-decided':
    case 'account-suspended':
    case 'account-reinstated':
    case 'invoice-issued':
    case 'deposit-hold-failed':
    case 'telling-given-up':
    case 'feature-reservation-ending':
    case 'guide-voiced':
    case 'visit-reminder':
      return { accountId: notice.accountId };
    case 'booking-confirmed':
    case 'booking-requested':
    case 'booking-lapsed':
    case 'host-booking-cancelled':
    case 'booking-withdrawn':
    case 'calendar-conflict':
    case 'outside-calendar-stopped':
    case 'outside-calendar-answering':
    case 'stay-paid':
    case 'setting-proposal-decided':
    case 'invoice-awaiting-host':
    case 'listing-reinstated':
      return { accountId: notice.hostId };
    case 'arrival-instructions':
    case 'administrator-acting':
    case 'payment-confirmed':
    case 'payment-reminder':
    case 'booking-accepted':
    case 'booking-declined':
    case 'booking-expired':
    case 'booking-cancelled':
    case 'message':
    case 'team-message':
      return { accountId: notice.accountId };
  }
}
