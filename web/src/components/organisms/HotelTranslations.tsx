import { useEffect, useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { HotelArea, HotelField, HotelForm, valueOf } from '@web/components/molecules/HotelForm';
import { LANGUAGES, LanguageOptions, languageName } from '@web/components/molecules/HotelOptions';
import { useCommand } from '@web/hooks/useCommand';
import { words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHotels, type Translation } from '@web/stores/hotels';

/**
 * The translations of a text (ADR 126): those it has, and a form that writes one (PUT …/translations/{language}), prefilled with
 * the language's text when it has one. `fields` names the texts translated (a type's name and description, an establishment's
 * description alone).
 */
export function HotelTranslations({
  own,
  written,
  fields,
  path,
  savedMessage,
}: {
  own: string | null | undefined;
  written: Translation[];
  fields: ('name' | 'description')[];
  path: string;
  savedMessage: string;
}) {
  const T = words();
  const command = useCommand();
  const holder = useRef<HTMLDivElement>(null);
  const list = written.length
    ? T.translations.existing.replace('{list}', written.map(w => languageName(w.language)).join(', '))
    : T.translations.none;
  const first = (LANGUAGES.find(([tag]) => tag !== own) || ['en'])[0];
  const textOf = (tag: string): Translation | Record<string, never> => written.find(w => w.language === tag) || {};
  const fill = () => {
    const form = holder.current?.closest('details')?.querySelector('form');
    if (!form) return;
    const E = form.elements;
    const text = textOf((E.namedItem('language') as HTMLSelectElement).value);
    if (fields.includes('name')) (E.namedItem('name') as HTMLInputElement).value = text.name || '';
    (E.namedItem('description') as HTMLTextAreaElement).value = text.description || '';
  };
  useEffect(fill, []);
  return (
    <details>
      <summary>{T.translations.title}</summary>
      <p class="muted small">
        {T.translations.note}
        {' ' + (own ? T.translations.own.replace('{name}', languageName(own)) : T.translations.unknownOwn)} {list}
      </p>
      <HotelForm
        onSend={async form => {
          const body: Record<string, string> = { description: valueOf(form, 'description').trim() };
          if (fields.includes('name')) body.name = valueOf(form, 'name').trim();
          const made = await command(path + '/translations/' + encodeURIComponent(valueOf(form, 'language')), {
            method: 'PUT',
            body,
            auth: useHotels.getState().auth,
          });
          if (made) {
            useAlert.getState().show('ok', savedMessage);
            void useHotels.getState().load();
          }
        }}
      >
        {busy => (
          <>
            <div class="field" ref={holder}>
              <label>{T.translations.language}</label>
              <select name="language" onChange={fill}>
                <LanguageOptions selected={first} except={own ?? null} />
              </select>
            </div>
            {fields.includes('name') && <HotelField name="name" label={T.translations.name} required />}
            <HotelArea name="description" label={T.translations.description} />
            <Button class="pill-btn" type="submit" busy={busy}>
              {T.translations.submit}
            </Button>
          </>
        )}
      </HotelForm>
    </details>
  );
}
