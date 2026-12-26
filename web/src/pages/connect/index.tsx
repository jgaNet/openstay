import { useEffect } from 'preact/hooks';

import { IntegrationCard } from '@web/components/organisms/connect/IntegrationCard';
import { PromptGroups } from '@web/components/organisms/connect/PromptGroups';
import { track } from '@web/lib/connect';

const COPY = {
  fr: {
    title: 'Votre prochain séjour. ',
    titleSpan: 'Votre IA préférée.',
    lede: 'Découvrez des logements, vérifiez les disponibilités et réservez votre prochain séjour directement depuis votre assistant IA préféré.',
    values: [
      [
        'Aucune commission de plateforme',
        "0 % pour le voyageur comme pour l'hôte. Les frais de paiement réels sont affichés, sans marge.",
      ],
      [
        'La recherche par votre IA',
        'Votre assistant cherche les logements publiés, leurs disponibilités et leur prix total.',
      ],
      ['Entre hôtes et voyageurs', "Vous réservez au prix fixé par l'hôte et échangez directement avec lui."],
      ['Un protocole ouvert', "Un seul serveur MCP pour tous les assistants : changez d'IA, gardez Akoste."],
    ],
    assistantsTitle: 'Choisissez votre assistant',
    assistantsText:
      "Installez le connecteur, connectez-vous seulement si un outil en a besoin, puis demandez. Aucun compte Akoste n'est nécessaire pour chercher.",
    journeyLabel: 'Le parcours',
    journey: [
      'Choisir un assistant',
      'Installer le connecteur',
      'Se connecter si besoin',
      'Demander',
      'Découvrir un logement',
      'Réserver, après votre approbation',
    ],
    examplesId: 'exemples',
    examplesTitle: 'Demandez simplement à votre IA.',
    examplesText:
      "Des demandes que les outils d'Akoste savent déjà traiter. Copiez-en une, collez-la dans votre assistant une fois Akoste connecté.",
    principleId: 'principe-title',
    principleTitle: "Akoste ne dépend d'aucune IA",
    principleText:
      "Le serveur MCP est la porte commune : les assistants sont des canaux interchangeables, et Akoste reste la source de vérité des logements, des disponibilités et des réservations. Un assistant ne réserve, ne paie ni ne publie jamais sans que vous ayez lu et approuvé l'opération sur Akoste.",
  },
  en: {
    title: 'Your next stay. ',
    titleSpan: 'Your favorite AI.',
    lede: 'Discover homes, check availability and book your next stay directly from your favorite AI assistant.',
    values: [
      [
        'No platform commissions',
        '0% for the traveller and for the host. Real payment fees are shown, with no margin.',
      ],
      ['AI-powered discovery', 'Your assistant searches published homes, their availability and their full price.'],
      ['Hosts and travellers, directly', 'You book at the price the host set and talk with them directly.'],
      ['An open protocol', 'One MCP server for every assistant: switch AI, keep Akoste.'],
    ],
    assistantsTitle: 'Choose your assistant',
    assistantsText:
      'Install the connector, sign in only if a tool needs it, then ask. No Akoste account is needed to search.',
    journeyLabel: 'The journey',
    journey: [
      'Choose an assistant',
      'Install the connector',
      'Sign in if needed',
      'Ask',
      'Discover a home',
      'Book, once you approve',
    ],
    examplesId: 'examples',
    examplesTitle: 'Just ask your AI.',
    examplesText:
      "Requests Akoste's tools already answer. Copy one and paste it into your assistant once Akoste is connected.",
    principleId: 'principle-title',
    principleTitle: 'Akoste depends on no single AI',
    principleText:
      'The MCP server is the common door: assistants are interchangeable channels, and Akoste remains the source of truth for homes, availability and bookings. An assistant never books, pays or publishes without you reading and approving the operation on Akoste.',
  },
};

/** The page's language as connect.js read it: French for any `fr…`, English otherwise. */
const pageLang = (): 'fr' | 'en' => (/^fr/i.test(document.documentElement.lang || '') ? 'fr' : 'en');

/**
 * The /connect page (the site's former connect.js): the assistants of connect-registry.js and the prompts it lists, in the page's language
 * (connect-i18n.js) — both still loaded, as data. It writes text only, never markup from data; what happened is announced as an
 * `akoste:analytics` event and nothing else.
 */
export default function ConnectPage() {
  const copy = COPY[pageLang()];
  const R = window.AkosteConnectRegistry;
  const I18N = window.AkosteConnectI18n;
  const ready = Boolean(R && I18N);
  useEffect(() => {
    if (ready) track('connect_page_viewed');
  }, [ready]);
  const T = I18N?.[pageLang()];
  const config = R?.configFrom(document);
  return (
    <>
      <section class="hero">
        <div class="wrap">
          <h1>
            {copy.title}
            <span>{copy.titleSpan}</span>
          </h1>
          <p class="lede">{copy.lede}</p>
          <ul class="values">
            {copy.values.map(([title, text]) => (
              <li key={title}>
                <svg aria-hidden="true">
                  <use href="#ic-check" />
                </svg>
                <span>
                  {title}
                  <small>{text}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="assistants" aria-labelledby="assistants-title">
        <div class="wrap">
          <div class="sec-head">
            <h2 id="assistants-title">{copy.assistantsTitle}</h2>
            <p>{copy.assistantsText}</p>
          </div>
          <ol class="journey" aria-label={copy.journeyLabel}>
            {copy.journey.map(step => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div class="integrations" id="integrations" style={{ marginTop: '20px' }}>
            {R &&
              T &&
              config &&
              R.resolveAll(config).map(integration => (
                <IntegrationCard
                  key={integration.id}
                  integration={integration}
                  T={T}
                  config={config}
                  discovery={R.protectedResourceUrl(config.mcpUrl)}
                />
              ))}
          </div>
        </div>
      </section>

      <section id={copy.examplesId} aria-labelledby={copy.examplesId + '-title'}>
        <div class="wrap">
          <div class="sec-head">
            <h2 id={copy.examplesId + '-title'}>{copy.examplesTitle}</h2>
            <p>{copy.examplesText}</p>
          </div>
          <div class="prompt-groups" id="prompt-groups">
            {R && T && <PromptGroups T={T} prompts={R.availablePrompts()} />}
          </div>
        </div>
      </section>

      <section aria-labelledby={copy.principleId}>
        <div class="wrap">
          <div class="principle">
            <h2 id={copy.principleId} style={{ fontSize: '1.3rem' }}>
              {copy.principleTitle}
            </h2>
            <p>{copy.principleText}</p>
          </div>
        </div>
      </section>
    </>
  );
}
