import { CoverArt } from '@web/components/atoms/CoverArt';
import { LineBreaks } from '@web/components/atoms/LineBreaks';
import { LinkedWords } from '@web/components/atoms/LinkedWords';
import { MapBox } from '@web/components/atoms/MapBox';
import { PhotoGallery } from '@web/components/molecules/PhotoGallery';
import { S, words } from '@web/lib/akoste';

const plural = (n: number, word: string) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;

type Props = {
  establishment: any;
  type: any;
  unit: any | null;
  establishmentId: string;
  /** The rooms of the type free on every night asked, once a stay is priced: « 2 / 3 libres à ces dates ». */
  unitsFact: string | null;
};

/**
 * A hotel's room type (the site's former room.js): the establishment and the type, its photos and its trader (its first unit's, an ordinary
 * listing's), its facts, where the hotel is, its other types, and why one can book in confidence.
 */
export function RoomDetails({ establishment, type, unit, establishmentId, unitsFact }: Props) {
  const T = words();
  const money = (c: number, cur?: string) => S().money(c, cur || type.currency || establishment.currency, T.locale);
  const units = type.unitIds || [];
  const photos = (unit && unit.photos) || [];
  // The consumer mediator the unit's professional host names (terms, article 6.9), shown only as an https link.
  const mediator =
    unit && unit.trader && unit.trader.mediator && /^https:\/\//.test(unit.trader.mediator.website)
      ? unit.trader.mediator
      : null;
  // A hotel's address is public: its exact point, the establishment's, or its first room's when the API has only that.
  const place = type.location || establishment.location || (unit && unit.location) || null;
  const others = (establishment.roomTypes || []).filter((x: any) => x.id !== type.id);
  const policy = unit && unit.cancellationPolicy ? T.policy[unit.cancellationPolicy] || unit.cancellationPolicy : '';
  return (
    <>
      <div class="listing-head">
        <div>
          <p class="kicker">
            {`${T.hotel} · `}
            <b>{establishment.name}</b>
          </p>
          <h1>{type.name}</h1>
          <p class="muted">{`${establishment.city}${establishment.country ? ', ' + establishment.country : ''}`}</p>
        </div>
      </div>
      {establishment.status !== 'published' ? <p class="alert notice">{T.notPublished}</p> : null}
      {photos.length ? (
        <PhotoGallery photos={photos} alt={type.name} />
      ) : (
        <div class="cover listing-cover">
          <CoverArt scene="city" />
        </div>
      )}
      <p class="desc">
        <LineBreaks text={type.description} />
      </p>
      <ul class="facts-list">
        <li>{plural(type.capacity, T.guests)}</li>
        <li>{`${money(type.nightlyPrice)} ${T.perNight}`}</li>
        <li>
          <span id="units-fact">{unitsFact ?? plural(units.length, T.units)}</span>
        </li>
        {policy ? <li>{policy}</li> : null}
      </ul>
      <h3>{T.establishment}</h3>
      {place ? (
        <>
          <p class="muted">{establishment.address || ''}</p>
          <MapBox
            class="place-map"
            id="place-map"
            draw={box =>
              (window as any).AkosteMap?.place(box, { ...place, withinMetres: 0, label: S().esc(establishment.name) })
            }
          />
        </>
      ) : null}
      <p class="desc">
        <LineBreaks text={establishment.description} />
      </p>
      {others.length ? (
        <>
          <h3>{T.otherTypes}</h3>
          <ul class="facts-list">
            {others.map((x: any) => (
              <li key={x.id}>
                <a href={`${location.search}#${encodeURIComponent(establishmentId)}/${encodeURIComponent(x.id)}`}>
                  {x.name}
                </a>
                {` · ${plural(x.capacity, T.guests)} · ${money(x.nightlyPrice, x.currency || establishment.currency)} ${T.perNight}`}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <section class="auth-card trust">
        <h3>{T.trust.title}</h3>
        <ul class="trust-list">
          <li class="ok">{T.trust.held}</li>
          <li class="ok">{T.trust.hidden}</li>
          <li class={unit && unit.trader ? 'ok' : 'no'}>
            {unit && unit.trader
              ? T.trust.trader
                  .replace('{name}', () => unit.trader.legalName)
                  .replace('{number}', () => unit.trader.registrationNumber)
              : T.trust.traderUnknown}
          </li>
          {mediator ? (
            <li class="ok">
              <LinkedWords
                text={T.trust.mediator}
                values={{
                  name: mediator.name,
                  website: (
                    <a href={mediator.website} target="_blank" rel="noopener">
                      {mediator.website}
                    </a>
                  ),
                }}
              />
            </li>
          ) : null}
          <li class="ok">{T.trust.claim}</li>
        </ul>
        <p class="alert notice trust-rule">{T.trust.never}</p>
      </section>
    </>
  );
}
