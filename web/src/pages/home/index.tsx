import { AskBox } from '@web/components/organisms/ask/AskBox';
import { AskThingsToDo } from '@web/components/organisms/home/AskThingsToDo';
import { ASK_TABS_COPY } from '@web/components/organisms/home/askTabsCopy';
import { AskTrip } from '@web/components/organisms/home/AskTrip';
import { HomeTabs } from '@web/components/organisms/home/HomeTabs';
import { lang } from '@web/lib/akoste';
import { today } from '@web/lib/ask';
import { ASK_MENU, ASK_WORDS } from '@web/lib/askWords';

/**
 * The home page's request (ADR 236): three questions in tabs, drawn in `#home-ask` — where to sleep (the sentence with blanks, its
 * places, where it is sent, its editor; the examples under it and the kinds of stay below the hero, the site's HTML, fill it), a
 * trip to prepare (opens the trips with it filled in) and what to do somewhere (opens the calendar, which finds it). The rest of
 * the page is the site's HTML; install.js, understand.js and examples.js stay loaded.
 */
export default function HomePage() {
  const copy = ASK_TABS_COPY[lang()];
  const words = ASK_WORDS[lang()];
  return (
    <HomeTabs
      label={copy.label}
      names={copy.tabs}
      panels={{
        sleep: (
          <form class="ask" id="ask" aria-label={copy.stay}>
            <AskBox words={words} menu={ASK_MENU[lang()]} />
          </form>
        ),
        trip: <AskTrip copy={copy.trip} today={today} />,
        do: <AskThingsToDo copy={copy.todo} today={today} />,
      }}
    />
  );
}
