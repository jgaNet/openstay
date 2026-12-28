import { IconSvg } from '@web/components/atoms/IconSvg';
import { SKY_OF, skyPath } from '@web/lib/tripView';

/** What a proposal says of its day (the storm fresh-proposals): whether it is under way, its weather, out of doors under rain. */
export type ProposalSkyData = {
  underway?: boolean;
  weather?: { sky: string; minC: number; maxC: number; rainChance: number | null } | null;
  wet?: boolean;
};

const COPY = {
  fr: {
    underway: 'En cours',
    wet: 'Dehors, sous la pluie : prévoyez une solution de repli',
    rain: (p: number) => `pluie ${p} %`,
    skies: {
      clear: 'Ciel dégagé',
      partlyCloudy: 'Partiellement nuageux',
      cloudy: 'Nuageux',
      fog: 'Brouillard',
      drizzle: 'Bruine',
      rain: 'Pluie',
      freezingRain: 'Pluie verglaçante',
      snow: 'Neige',
      showers: 'Averses',
      snowShowers: 'Averses de neige',
      thunderstorm: 'Orage',
    } as Record<string, string>,
  },
  en: {
    underway: 'Under way',
    wet: 'Outdoors, in the rain: have a plan B',
    rain: (p: number) => `${p}% rain`,
    skies: {
      clear: 'Clear sky',
      partlyCloudy: 'Partly cloudy',
      cloudy: 'Cloudy',
      fog: 'Fog',
      drizzle: 'Drizzle',
      rain: 'Rain',
      freezingRain: 'Freezing rain',
      snow: 'Snow',
      showers: 'Showers',
      snowShowers: 'Snow showers',
      thunderstorm: 'Thunderstorm',
    } as Record<string, string>,
  },
};

/** The sky's name in the page's words (clear, rain…), as the forecast says it. */
export const skyName = (sky: string, locale: string): string =>
  (locale.startsWith('fr') ? COPY.fr : COPY.en).skies[sky] || '';

/**
 * A proposal's day as Akoste knows it (the storm fresh-proposals): « En cours » when it has started and is not over, the forecast of
 * its day where it is (its sky, its temperatures, its chance of rain), and a word when it is out of doors under rain. Nothing when
 * none is known: a forecast missing is not said to be fine.
 */
export function ProposalSky({ item, locale }: { item: ProposalSkyData; locale: string }) {
  const t = locale.startsWith('fr') ? COPY.fr : COPY.en;
  const weather = item.weather ?? null;
  if (!weather && !item.underway && !item.wet) return null;
  const number = (n: number) => String(Math.round(n));
  return (
    <div class="proposal-sky" data-sky={weather?.sky ?? ''}>
      {item.underway ? <span class="proposal-chip proposal-underway">{t.underway}</span> : null}
      {weather ? (
        <span class="proposal-chip proposal-weather">
          <IconSvg path={skyPath(SKY_OF[weather.sky])} />
          {[
            t.skies[weather.sky] || '',
            `${number(weather.minC)}–${number(weather.maxC)} °C`,
            typeof weather.rainChance === 'number' ? t.rain(weather.rainChance) : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      ) : null}
      {item.wet ? <span class="proposal-chip proposal-wet">{t.wet}</span> : null}
    </div>
  );
}
