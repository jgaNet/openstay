import { Button } from '@web/components/atoms/Button';
import { HotelArea, HotelField, HotelForm, valueOf } from '@web/components/molecules/HotelForm';
import { CountryOptions, LanguageOptions } from '@web/components/molecules/HotelOptions';
import { useCommand } from '@web/hooks/useCommand';
import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHotels, type Organisation } from '@web/stores/hotels';

/** An establishment opened (POST /establishments), in draft, for one of the person's organisations. */
export function HotelOpenForm({ organisations }: { organisations: Organisation[] }) {
  const T = words();
  const O = T.open;
  const command = useCommand();
  const auth = useHotels(state => state.auth);
  return (
    <details class="auth-card">
      <summary>
        <b>{O.title}</b>
      </summary>
      <HotelForm
        onSend={async form => {
          const v = (name: string) => valueOf(form, name);
          const made = await command('/establishments', {
            body: {
              organisationId: v('organisationId'),
              name: v('name').trim(),
              description: v('description').trim(),
              address: v('address').trim(),
              city: v('city').trim(),
              country: v('country').trim().toUpperCase(),
              currency: v('currency').trim().toUpperCase() || undefined,
              receptionHours: v('from') && v('to') ? { from: v('from'), to: v('to') } : null,
              language: v('language'),
            },
            auth,
          });
          if (made) {
            useAlert.getState().show('ok', O.done);
            void useHotels.getState().load();
          }
        }}
      >
        {busy => (
          <>
            <div class="field">
              <label>{O.organisation}</label>
              <select name="organisationId">
                {organisations.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>{' '}
            <HotelField name="name" label={O.name} required /> <HotelArea name="description" label={O.description} />{' '}
            <HotelField name="address" label={O.address} required />{' '}
            <div class="two">
              <HotelField name="city" label={O.city} required />
              <div class="field">
                <label>{O.country}</label>
                <select name="country">
                  <CountryOptions />
                </select>
              </div>
            </div>{' '}
            <div class="two">
              <HotelField name="currency" label={O.currency} maxLength={3} defaultValue="EUR" />
              <div class="field">
                <label>{O.reception}</label>
                <div class="inline">
                  <input name="from" type="time" defaultValue="07:00" />
                  <input name="to" type="time" defaultValue="23:00" />
                </div>
              </div>
            </div>{' '}
            <div class="field">
              <label>{O.language}</label>
              <select name="language">
                <LanguageOptions />
              </select>
            </div>{' '}
            <Button class="pill-btn primary" type="submit" busy={busy}>
              {O.submit}
            </Button>
          </>
        )}
      </HotelForm>
    </details>
  );
}
