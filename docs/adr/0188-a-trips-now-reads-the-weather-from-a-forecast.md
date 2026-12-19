# 188. A trip's « now » reads the weather from a forecast

Date: 2026-12-19. **Accepted**, by the maintainer: « que faire maintenant », asked of the assistant and from the trip's view, is an
action of the MCP server too, and « il pourra également prendre en compte la météo du jour, de l'heure, des problèmes éventuels ».
The provider is Open-Meteo, agreed by the maintainer the same day.

## Context

A member on a trip asks what to do now. The assistant could answer from the trip (`get_trip`) and from its own knowledge, but not
from what it cannot know: the weather where the trip is today, the hour it is there, and what is left to settle — a night with
nowhere to sleep, a booking cancelled, a table still to book (the trips storm). The weather is an outside system and the local hour
depends on the place's time zone, which Akoste does not keep.

## Decision

- **A trip now is a read of Trips, `GetTripNow`** (`GET /trips/{id}/now`, `get_trip_now`): the day from Akoste's one clock, where it
  falls in the trip, tonight's stage and the next, the day's visits, and the problems from that day on, each with its kind and its
  day. It is derived from the trip and its bookings' statuses as Booking states them, and decides nothing.
- **The weather comes from a port Trips owns, `ITripWeather`**: a point and a number of days in, the place's time zone, its offset
  from UTC and its days and hours out, the sky in words (`clear`, `rain`, `thunderstorm`…), never a provider's codes. It is read at
  tonight's stage, else the day's first visit with a point, else the next stage; during the trip and in the week before it.
- **The forecast is Open-Meteo's**, at `WEATHER_FORECAST_URL` (its public API `https://api.open-meteo.com/v1/forecast`, its customer
  API with `WEATHER_FORECAST_API_KEY`, or a server of one's own, which answers the same shape). Asked with a timeout of five seconds.
- **The forecast gives the place's time**: with it, the day is the place's own and its local time is answered; without it, the day
  is Akoste's and no local time is answered.
- **No weather is not a refusal.** A server with no forecast configured, a forecast that fails or a trip with no located place is
  answered without the weather, with the name of what kept it (`WeatherNotConfigured`, `WeatherUnavailable`, `PlaceNotLocated`,
  `TooFarAhead`, `TripOver`) in `weatherMissing`: what the trip knows is still worth answering, and the assistant says it does not
  know the weather rather than guessing it.
- **The assistant's `what_to_do_now`** (a composed tool, ADR 171) finds the trip under way, else the next, asks `get_trip_now` and
  adds each visit's route from tonight's stage, whether its time has passed, the day's round and the route to the next stage
  (ADR 187). It writes nothing; the steps it proposes run as any other.

## Consequences

- Open-Meteo's public API is free for non-commercial use only. The production configuration leaves `WEATHER_FORECAST_URL` to set:
  the public API while Akoste is not used commercially, then the customer API with its key, or a server of one's own.
- The local time is only as good as the forecast's time zone: a trip with no located place answers Akoste's day, in UTC.
- A forecast is asked at each read, a few per conversation; a cache is added if the use grows.
