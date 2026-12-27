import { useEffect, useRef, useState } from 'preact/hooks';

import { knownPoint, T, U } from '@web/lib/searchQuery';

type Town = { name: string; label: string; area?: boolean; latitude?: number; longitude?: number };

/**
 * The destination, which suggests towns as one types (a combobox, the site's former search.js): the town being typed is the text after the
 * last comma; a region or a département of France is proposed first when the destination is one place. A town picked is written
 * in the field, and its point kept for a search around it. The field's value is its form's: the search page's place blank reads it.
 */
export function CityCombobox({
  name,
  value,
  placeholder,
  listLabel,
}: {
  name: string;
  value: string;
  placeholder?: string;
  listLabel: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [offered, setOffered] = useState<Town[]>([]);
  const [active, setActive] = useState(-1);
  const typing = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const close = () => {
    setOffered([]);
    setActive(-1);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const typed = () => {
    const parts = (input.current?.value ?? '').split(',');
    return parts[parts.length - 1].trim();
  };
  const pick = (town: Town | undefined) => {
    const field = input.current;
    if (!town || !field) return;
    const parts = field.value.split(',');
    parts[parts.length - 1] = parts.length > 1 ? ` ${town.name}` : town.name;
    field.value = parts.join(',');
    if (!town.area) knownPoint(town.name, { latitude: town.latitude as number, longitude: town.longitude as number });
    close();
    field.focus();
  };
  async function suggest() {
    const field = input.current;
    if (!field) return;
    const text = typed();
    const mine = ++typing.current;
    // A region or a département of France ("Fin", "29") is proposed first, when the destination is one place, not a list of towns.
    if (text.length < 2) return close();
    const areas: Town[] =
      U() && !field.value.includes(',')
        ? U()
            .areasLike(text, T().lang)
            .map((label: string) => ({ name: label, label, area: true }))
        : [];
    const places = (window as any).AkostePlaces;
    const found: Town[] = places ? await places.suggest(text, T().lang) : [];
    if (mine !== typing.current || document.activeElement !== field) return;
    const towns = [...areas, ...found].slice(0, 6);
    if (!towns.length) return close();
    setOffered(towns);
    setActive(-1);
  }
  const open = offered.length > 0;
  return (
    <>
      <input
        ref={input}
        id="city"
        name={name}
        defaultValue={value}
        type="search"
        autocomplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open ? 'true' : 'false'}
        aria-controls="city-suggestions"
        aria-activedescendant={open && active >= 0 ? `city-option-${active}` : undefined}
        placeholder={placeholder}
        enterkeyhint="done"
        onInput={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(suggest, 250);
        }}
        onKeyDown={event => {
          if (!open) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActive((active + 1) % offered.length);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive(active <= 0 ? offered.length - 1 : active - 1);
          } else if (event.key === 'Enter' && active >= 0) {
            event.preventDefault();
            pick(offered[active]);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            close();
          }
        }}
        onBlur={() => setTimeout(close, 100)}
      />
      <ul class="city-suggestions" id="city-suggestions" role="listbox" aria-label={listLabel} hidden={!open}>
        {offered.map((town, i) => (
          <li
            key={town.label}
            id={`city-option-${i}`}
            role="option"
            aria-selected={i === active ? 'true' : 'false'}
            // Picked on the press, before the field loses its focus.
            onMouseDown={event => {
              event.preventDefault();
              pick(town);
            }}
          >
            {town.label}
          </li>
        ))}
      </ul>
    </>
  );
}
