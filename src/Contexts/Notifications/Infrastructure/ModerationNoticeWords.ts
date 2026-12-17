import {
  AccountSuspensionNoticeBody,
  ListingReinstatedNoticeBody,
  ModerationDecidedNoticeBody,
  ModerationSubject,
} from '@Contexts/Notifications/Domain/Notice/DTOs';

type Lang = 'fr' | 'en';

/**
 * What a notice of a moderation decision, a suspension or a reinstatement says, in the account's language (ADR 154): the title the
 * inbox and the email's subject share, the line the inbox shows, the paragraphs of the email, the administrator's words quoted as the
 * statement of reasons (never for a reporter), and the page where the person acts, from the site's root (without `/en`).
 */
export interface ModerationWords {
  title: string;
  line: string;
  paragraphs: string[];
  quote: string | null;
  after: string[];
  action: { label: string; path: string };
}

/** What the subject is, as its owner reads it: « votre message », « your review ». */
const YOURS: Record<ModerationSubject, [string, string]> = {
  message: ['votre message', 'your message'],
  review: ['votre avis', 'your review'],
  listing: ['votre annonce', 'your listing'],
  'passport-photo': ['la photo de votre passeport', 'your passport photo'],
  experience: ['votre expérience', 'your experience'],
};

/** What was done to the subject when the decision was upheld, as its owner reads it. */
const TAKEN: Record<ModerationSubject, [string, string]> = {
  message: [
    'Votre message a été masqué aux deux participants de la conversation',
    'Your message was hidden from both sides of the conversation',
  ],
  review: ['Votre avis a été retiré, avec sa réponse', 'Your review was removed, with its reply'],
  listing: [
    'Votre annonce a été suspendue : elle n’est plus proposée ni réservable',
    'Your listing was suspended: it is no longer offered or bookable',
  ],
  'passport-photo': ['La photo de votre passeport a été supprimée', 'Your passport photo was deleted'],
  experience: [
    'Votre expérience a été suspendue : elle n’est plus montrée ni trouvée dans la recherche',
    'Your experience was suspended: it is no longer shown or found in the search',
  ],
};

/** What is given back when the decision is reversed on appeal, as its owner reads it. */
const GIVEN_BACK: Record<ModerationSubject, [string, string]> = {
  message: [
    'Votre message est de nouveau visible dans la conversation.',
    'Your message can be read in the conversation again.',
  ],
  review: ['Votre avis est de nouveau publié, avec sa réponse.', 'Your review is published again, with its reply.'],
  listing: ['Votre annonce est de nouveau publiée et réservable.', 'Your listing is published and bookable again.'],
  'passport-photo': [
    'La photo supprimée ne peut pas être restaurée : vous pouvez en ajouter une à nouveau depuis votre passeport.',
    'The deleted photo cannot be restored: you may set a photo again from your passport.',
  ],
  experience: [
    'Votre expérience est de nouveau montrée, selon son état.',
    'Your experience is shown again, as its status says.',
  ],
};

/** What a report was about, as its reporter reads it: « le message que vous avez signalé ». */
const REPORTED: Record<ModerationSubject, [string, string]> = {
  message: ['le message que vous avez signalé', 'the message you reported'],
  review: ['l’avis que vous avez signalé', 'the review you reported'],
  listing: ['l’annonce que vous avez signalée', 'the listing you reported'],
  'passport-photo': ['la photo de passeport que vous avez signalée', 'the passport photo you reported'],
  experience: ['l’expérience que vous avez signalée', 'the experience you reported'],
};

const day = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The words of a moderation decision for a reporter or for the owner of its subject. */
export function moderationDecidedWords(notice: Omit<ModerationDecidedNoticeBody, 'lang'>, lang: Lang): ModerationWords {
  const fr = lang === 'fr';
  const pick = ([f, e]: [string, string]) => (fr ? f : e);
  const support = { label: fr ? 'Écrire au support' : 'Write to support', path: 'support/' };

  if (notice.role === 'reporter') {
    const what = pick(REPORTED[notice.subject]);
    const said: Record<ModerationDecidedNoticeBody['outcome'], [string, string]> = {
      upheld: [
        `Nous avons examiné votre signalement : ${what} enfreint nos conditions d’utilisation, et nous l’avons retiré.`,
        `We reviewed your report: ${what} breaks our terms of use, and we removed it.`,
      ],
      dismissed: [
        `Nous avons examiné votre signalement : ${what} n’enfreint pas nos conditions d’utilisation, et reste en ligne.`,
        `We reviewed your report: ${what} does not break our terms of use, and stays online.`,
      ],
      'appeal-confirmed': [
        `La personne concernée a contesté la décision prise sur ${what}. Un autre administrateur l’a réexaminée : la décision est maintenue.`,
        `The person concerned appealed the decision on ${what}. Another administrator reviewed it: the decision stands.`,
      ],
      'appeal-reversed': [
        `La personne concernée a contesté la décision prise sur ${what}. Un autre administrateur l’a réexaminée : la décision est annulée, et le contenu est de nouveau visible.`,
        `The person concerned appealed the decision on ${what}. Another administrator reviewed it: the decision is reversed, and the content can be seen again.`,
      ],
    };
    return {
      title: fr ? 'Votre signalement a été examiné' : 'Your report was reviewed',
      line: pick(said[notice.outcome]),
      paragraphs: [pick(said[notice.outcome])],
      quote: null,
      after: [fr ? 'Merci de nous aider à garder Akoste sûr.' : 'Thank you for helping keep Akoste safe.'],
      action: support,
    };
  }

  const yours = pick(YOURS[notice.subject]);
  if (notice.outcome === 'appeal-confirmed' || notice.outcome === 'appeal-reversed') {
    const reversed = notice.outcome === 'appeal-reversed';
    const verdict = reversed
      ? fr
        ? `Un autre administrateur a réexaminé votre contestation : la décision prise sur ${yours} est annulée.`
        : `Another administrator reviewed your appeal: the decision on ${yours} is reversed.`
      : fr
        ? `Un autre administrateur a réexaminé votre contestation : la décision prise sur ${yours} est maintenue.`
        : `Another administrator reviewed your appeal: the decision on ${yours} stands.`;
    return {
      title: fr ? 'Votre contestation a été examinée' : 'Your appeal was reviewed',
      line: verdict,
      paragraphs: [verdict, fr ? 'Ses motifs :' : 'The reasons given:'],
      quote: notice.note,
      after: reversed
        ? [pick(GIVEN_BACK[notice.subject])]
        : [
            fr
              ? 'Cette décision est définitive sur Akoste. Vous pouvez encore saisir un organe de règlement extrajudiciaire des litiges ou le juge.'
              : 'This decision is final on Akoste. You may still turn to an out-of-court dispute settlement body or to the courts.',
          ],
      action:
        reversed && notice.subject === 'passport-photo'
          ? { label: fr ? 'Ouvrir mon passeport' : 'Open my passport', path: 'passport/' }
          : support,
    };
  }

  // An upheld decision: what was taken away, why, and until when it can be appealed (DSA art. 17 and 20).
  const until = notice.appealUntil ? day(notice.appealUntil, lang) : null;
  const taken = pick(TAKEN[notice.subject]);
  return {
    title: fr ? 'Une décision de modération vous concerne' : 'A moderation decision concerns you',
    line: `${taken}.`,
    paragraphs: [
      fr
        ? `${taken}, à la suite d’un signalement, parce qu’un administrateur d’Akoste a estimé qu’il enfreint nos conditions d’utilisation. Ses motifs :`
        : `${taken}, following a report, because an administrator of Akoste found that it breaks our terms of use. The reasons given:`,
    ],
    quote: notice.note,
    after: until
      ? [
          fr
            ? `Si vous n’êtes pas d’accord, vous pouvez contester cette décision jusqu’au ${until}, en expliquant pourquoi. Un autre administrateur que celui qui l’a prise la réexaminera, et vous serez informé de sa réponse.`
            : `If you disagree, you may appeal this decision until ${until}, saying why. Another administrator than the one who took it will review it, and you will be told the answer.`,
        ]
      : [],
    action: until
      ? {
          label: fr ? 'Contester la décision' : 'Appeal the decision',
          path: `appeal/?report=${encodeURIComponent(notice.reportId)}`,
        }
      : support,
  };
}

/** The words of an account's suspension, or of its reinstatement, for its holder (ADR 154). */
export function accountSuspensionWords(notice: Omit<AccountSuspensionNoticeBody, 'lang'>, lang: Lang): ModerationWords {
  const fr = lang === 'fr';
  const support = { label: fr ? 'Écrire au support' : 'Write to support', path: 'support/' };
  if (notice.kind === 'account-suspended') {
    const line = fr
      ? `Un administrateur d’Akoste a suspendu votre compte le ${day(notice.at, lang)} : vous ne pouvez plus vous connecter, et vos annonces ne sont plus proposées.`
      : `An administrator of Akoste suspended your account on ${day(notice.at, lang)}: you can no longer sign in, and your listings are no longer offered.`;
    return {
      title: fr ? 'Votre compte est suspendu' : 'Your account is suspended',
      line,
      paragraphs: [line, fr ? 'Ses motifs :' : 'The reasons given:'],
      quote: notice.reason,
      after: [
        fr
          ? 'Si vous n’êtes pas d’accord, répondez en écrivant au support : un autre administrateur réexaminera la suspension.'
          : 'If you disagree, write to support: another administrator will review the suspension.',
      ],
      action: support,
    };
  }
  const line = fr
    ? 'Un administrateur d’Akoste a levé la suspension de votre compte : vous pouvez de nouveau vous connecter.'
    : 'An administrator of Akoste lifted the suspension of your account: you can sign in again.';
  return {
    title: fr ? 'Votre compte est rétabli' : 'Your account is reinstated',
    line,
    paragraphs: [line, fr ? 'Sa note :' : 'Their note:'],
    quote: notice.reason,
    after: [],
    action: { label: fr ? 'Se connecter' : 'Sign in', path: 'account/' },
  };
}

/** The words of a listing an administrator reinstated, for its host (ADR 154). */
export function listingReinstatedWords(notice: Omit<ListingReinstatedNoticeBody, 'lang'>, lang: Lang): ModerationWords {
  const fr = lang === 'fr';
  const line = fr
    ? `Un administrateur d’Akoste a levé la suspension de votre annonce « ${notice.title} » : elle est de nouveau publiée et réservable.`
    : `An administrator of Akoste lifted the suspension of your listing “${notice.title}”: it is published and bookable again.`;
  return {
    title: fr ? 'Votre annonce est rétablie' : 'Your listing is reinstated',
    line,
    paragraphs: [line, fr ? 'Sa note :' : 'Their note:'],
    quote: notice.note,
    after: [],
    action: { label: fr ? 'Voir mes annonces' : 'See my listings', path: 'host/' },
  };
}
