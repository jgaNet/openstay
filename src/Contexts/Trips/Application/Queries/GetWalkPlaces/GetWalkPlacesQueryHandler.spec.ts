import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';

import { ITripFeatures } from '@Contexts/Trips/Application/Ports/ITripFeatures';
import { ITripSights, TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';
import { OpenTripFeatures } from '@Contexts/Trips/Infrastructure/OpenTripFeatures';
import { GetWalkPlacesQueryHandler, WALK_AROUND_KM } from './GetWalkPlacesQueryHandler';

/** The places a walk tells (ADR 245): the sites around the walker, the nearest first, places to eat left out; reserved first. */
const as = (accountId: string) => ({ auth: { subjectId: accountId, role: 'USER' } }) as unknown as ExecutionContext;
const nobody = { auth: {} } as unknown as ExecutionContext;
const NIMES = { lat: 43.8367, lng: 4.3601 };
const sight = (id: string, lat: number, lng: number, classes: string[] = ['Museum']): TripSight => ({
  id,
  title: id,
  summary: `${id}, as the source says it`,
  classes,
  place: { name: 'Nîmes', lat, lng },
  hours: [],
  imageUrl: null,
  url: null,
  publisher: null,
});

function handler(found: TripSight[], features: ITripFeatures = new OpenTripFeatures()) {
  const asked: { km: number; wanted: string; lang: string }[] = [];
  const sights: ITripSights = {
    async sightsAround(_point, km, wanted, lang) {
      asked.push({ km, wanted, lang });
      return Result.ok(found);
    },
  };
  return { handler: new GetWalkPlacesQueryHandler({} as IAgendaQueries, sights, features), asked };
}

describe('The places of a walk', () => {
  it('answers the sites within a kilometre and a half, the nearest first, places to eat left out', async () => {
    const { handler: walk, asked } = handler([
      sight('tour-magne', 43.8405, 4.3495),
      sight('arenes', 43.8348, 4.3597),
      sight('bistrot', 43.8366, 4.3602, ['Restaurant']),
      sight('pont-du-gard', 43.9475, 4.5353),
    ]);
    const places = await walk.execute({ ...NIMES, lang: 'en' }, as('ana'));
    expect(asked).toEqual([{ km: WALK_AROUND_KM, wanted: 'sites', lang: 'en' }]);
    expect(places.data!.places.map(p => p.id)).toEqual(['arenes', 'tour-magne']);
    expect(places.data!.places[0]).toMatchObject({ kind: 'culture', summary: 'arenes, as the source says it' });
  });

  it('refuses an account the walk mode is not open to, before asking for any place', async () => {
    const { handler: walk, asked } = handler([sight('arenes', 43.8348, 4.3597)], {
      isOpenTo: async (feature, accountId) => feature === 'walk-mode' && accountId === 'chosen',
    });
    expect((await walk.execute(NIMES, as('ana'))).error?.type).toBe('WalkModeNotOpen');
    expect(asked).toEqual([]);
    expect((await walk.execute(NIMES, as('chosen'))).data!.places.map(p => p.id)).toEqual(['arenes']);
  });

  it('refuses a point that is not one, and a caller who is not signed in', async () => {
    const { handler: walk } = handler([]);
    expect((await walk.execute({ lat: 120, lng: 0 }, as('ana'))).error?.type).toBe('InvalidWalkPoint');
    expect((await walk.execute(NIMES, nobody)).isFailure()).toBe(true);
  });
});
