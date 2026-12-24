import { Button } from '@web/components/atoms/Button';
import { HotelField, HotelForm, valueOf } from '@web/components/molecules/HotelForm';
import { useCommand } from '@web/hooks/useCommand';
import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHotels, type Organisation, type Trader } from '@web/stores/hotels';

/**
 * Before an establishment: the organisation it belongs to (POST /organisations) and the trader information of the professional
 * who runs it (PUT /hosts/me/trader), with the consumer mediator it adheres to (terms, article 6.9).
 */
export function HotelSetup({ organisations, trader }: { organisations: Organisation[]; trader: Trader | null }) {
  const T = words();
  const S_ = T.setup;
  const command = useCommand();
  const auth = useHotels(state => state.auth);
  const mediator = (trader && trader.mediator) || null;
  return (
    <>
      <h2>{S_.title}</h2>{' '}
      <ul class="trust-list">
        <li class={organisations.length ? 'ok' : 'no'}>
          {organisations.length
            ? S_.organisations.replace('{names}', organisations.map(x => x.name).join(', '))
            : S_.noOrganisation}
        </li>{' '}
        <li class={trader ? 'ok' : 'no'}>
          {trader
            ? S_.trader.replace('{name}', trader.legalName).replace('{number}', trader.registrationNumber)
            : S_.noTrader}
        </li>{' '}
        {trader && (
          <li class={trader.mediator ? 'ok' : 'no'}>
            {trader.mediator ? S_.mediator.replace('{name}', () => trader.mediator!.name) : S_.noMediator}
          </li>
        )}
      </ul>
      {!organisations.length && (
        <HotelForm
          onSend={async form => {
            const made = await command('/organisations', { body: { name: valueOf(form, 'name').trim() }, auth });
            if (made) {
              useAlert.getState().show('ok', S_.organisationCreated);
              void useHotels.getState().start();
            }
          }}
        >
          {busy => (
            <div class="inline">
              <HotelField name="name" label={S_.organisationName} required maxLength={100} />
              <Button class="pill-btn" type="submit" busy={busy}>
                {S_.createOrganisation}
              </Button>
            </div>
          )}
        </HotelForm>
      )}
      <details>
        <summary>{trader ? S_.updateTrader : S_.declareTrader}</summary>
        <HotelForm
          class="trader-form"
          onSend={async form => {
            const mediatorName = valueOf(form, 'mediatorName').trim();
            const mediatorWebsite = valueOf(form, 'mediatorWebsite').trim();
            const made = await command('/hosts/me/trader', {
              method: 'PUT',
              body: {
                legalName: valueOf(form, 'legalName').trim(),
                registrationNumber: valueOf(form, 'registrationNumber').trim(),
                address: valueOf(form, 'address').trim(),
                mediator: mediatorName || mediatorWebsite ? { name: mediatorName, website: mediatorWebsite } : null,
              },
              auth,
            });
            if (made) {
              useAlert.getState().show('ok', S_.traderDeclared);
              void useHotels.getState().start();
            }
          }}
        >
          {busy => (
            <>
              <HotelField name="legalName" label={S_.legalName} required defaultValue={trader?.legalName || ''} />
              <HotelField
                name="registrationNumber"
                label={S_.registrationNumber}
                required
                defaultValue={trader?.registrationNumber || ''}
              />
              <HotelField name="address" label={S_.address} required defaultValue={trader?.address || ''} />
              <HotelField
                name="mediatorName"
                label={S_.mediatorName}
                maxLength={200}
                defaultValue={mediator?.name || ''}
              />
              <HotelField
                name="mediatorWebsite"
                label={S_.mediatorWebsite}
                type="url"
                placeholder="https://"
                maxLength={300}
                defaultValue={mediator?.website || ''}
              />
              <p class="muted small">{S_.mediatorHint}</p>
              <Button class="pill-btn" type="submit" busy={busy}>
                {S_.declare}
              </Button>
            </>
          )}
        </HotelForm>
      </details>
    </>
  );
}
