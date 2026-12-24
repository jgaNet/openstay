import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useAccount } from '@web/stores/account';

type Trader = {
  legalName?: string;
  registrationNumber?: string;
  address?: string;
  mediator?: { name?: string; website?: string } | null;
};

const COPY = {
  fr: {
    title: 'Informations de professionnel',
    tag: 'Déclarées',
    lede: "Si vous louez à titre professionnel, ces informations sont montrées aux voyageurs sur vos annonces (article 6 des conditions). Un particulier n'a rien à déclarer.",
    legalName: 'Raison sociale',
    registrationNumber: "Numéro d'immatriculation (SIRET, RCS…)",
    address: 'Adresse du siège',
    mediatorName: 'Médiateur de la consommation',
    mediatorWebsite: 'Site du médiateur',
    mediatorNote:
      'Obligatoire si vous louez à titre professionnel à des particuliers : le médiateur auquel vous adhérez (article 6.9 des conditions).',
    declare: 'Déclarer',
    clear: 'Retirer mes informations',
  },
  en: {
    title: 'Professional information',
    tag: 'Declared',
    lede: 'If you let as a professional, this information is shown to travellers on your listings (article 6 of the terms). A private host has nothing to declare.',
    legalName: 'Company name',
    registrationNumber: 'Registration number (SIRET, RCS…)',
    address: 'Registered address',
    mediatorName: 'Consumer mediator',
    mediatorWebsite: "Mediator's website",
    mediatorNote:
      'Required if you let as a professional to consumers: the mediator you adhere to (article 6.9 of the terms).',
    declare: 'Declare',
    clear: 'Remove my information',
  },
};

/**
 * A professional host's trader information (ADR 80), shown to travellers on the host's listings, with the consumer mediator the
 * host adheres to (terms, article 6.9): declared again to change it, removed for a host who no longer lets as a professional.
 */
export function TraderCard({ configured }: { configured: boolean }) {
  const T = words();
  const L = T.labels;
  const copy = COPY[lang()];
  const { me, auth } = useAccount();
  const { show, hide } = useAlert();
  const command = useCommand();
  const [submitting, runSubmit] = useBusy();
  const [clearing, runClear] = useBusy();
  const [declared, setDeclared] = useState<Trader | null | undefined>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const host = (me?.roles || []).includes('host');

  const read = useCallback(async () => {
    const r = await S().call<Trader>('/hosts/me/trader', { auth });
    const trader = r.status === 200 && r.data && r.data.legalName ? r.data : null;
    const F = form.current?.elements;
    const set = (name: string, value: string | undefined) => {
      const input = F?.namedItem(name) as HTMLInputElement | null;
      if (input) input.value = value || '';
    };
    set('legalName', trader?.legalName);
    set('registrationNumber', trader?.registrationNumber);
    set('address', trader?.address);
    set('mediatorName', trader?.mediator?.name);
    set('mediatorWebsite', trader?.mediator?.website);
    setDeclared(trader);
  }, [auth]);
  useEffect(() => {
    if (host) void read();
  }, [host, read]);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!configured || !host) return;
    hide();
    const F = (name: string) => (form.current?.elements.namedItem(name) as HTMLInputElement).value.trim();
    let made = null;
    await runSubmit(async () => {
      const mediatorName = F('mediatorName');
      const mediatorWebsite = F('mediatorWebsite');
      made = await command('/hosts/me/trader', {
        method: 'PUT',
        body: {
          legalName: F('legalName'),
          registrationNumber: F('registrationNumber'),
          address: F('address'),
          mediator: mediatorName || mediatorWebsite ? { name: mediatorName, website: mediatorWebsite } : null,
        },
        auth,
      });
    });
    if (!made) return;
    show('ok', L.traderDeclared);
    await read();
  };
  const clear = async () => {
    hide();
    let made = null;
    await runClear(async () => {
      made = await command('/hosts/me/trader/clear', { auth });
    });
    if (!made) return;
    show('ok', L.traderCleared);
    await read();
  };

  const loaded = declared !== undefined;
  return (
    <FoldCard
      fold="professional"
      titleId="trader-title"
      when="host"
      title={copy.title}
      tag={
        <span class="tag" id="trader-tag" hidden={!declared}>
          {copy.tag}
        </span>
      }
    >
      <p class="lede">{copy.lede}</p>
      <form id="form-trader" noValidate ref={form} onSubmit={submit}>
        <div class="field">
          <label for="trader-legalName">{copy.legalName}</label>
          <input
            id="trader-legalName"
            name="legalName"
            type="text"
            maxLength={200}
            autocomplete="organization"
            required
          />
        </div>
        <div class="field">
          <label for="trader-registrationNumber">{copy.registrationNumber}</label>
          <input id="trader-registrationNumber" name="registrationNumber" type="text" maxLength={50} required />
        </div>
        <div class="field">
          <label for="trader-address">{copy.address}</label>
          <input
            id="trader-address"
            name="address"
            type="text"
            maxLength={500}
            autocomplete="street-address"
            required
          />
        </div>
        <div class="field">
          <label for="trader-mediatorName">{copy.mediatorName}</label>
          <input id="trader-mediatorName" name="mediatorName" type="text" maxLength={200} />
        </div>
        <div class="field">
          <label for="trader-mediatorWebsite">{copy.mediatorWebsite}</label>
          <input id="trader-mediatorWebsite" name="mediatorWebsite" type="url" placeholder="https://" maxLength={300} />
        </div>
        <p class="muted small">{copy.mediatorNote}</p>
        <div class="inline">
          <Button class="pill-btn primary" id="trader-submit" type="submit" busy={submitting} disabled={!configured}>
            {declared ? L.traderUpdate : loaded ? L.traderDeclare : copy.declare}
          </Button>
          <Button class="pill-btn" id="trader-clear" type="button" hidden={!declared} busy={clearing} onClick={clear}>
            {copy.clear}
          </Button>
        </div>
      </form>
    </FoldCard>
  );
}
