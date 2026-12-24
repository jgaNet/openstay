import type { JSX } from 'preact';
import { useState } from 'preact/hooks';

let fields = 0;

type FieldProps = Omit<JSX.InputHTMLAttributes<HTMLInputElement>, 'label'> & {
  name: string;
  label: string;
  /** Across the form's width (`.field.wide`). */
  wide?: boolean;
};

/**
 * A field of a form (a hotel's, a listing's in the assistant's editor): a text field unless it says its type, named by its label
 * (an id of its own on the page, unless it is given one).
 */
export function HotelField({ name, label, type = 'text', wide = false, ...rest }: FieldProps) {
  const [id] = useState(() => (typeof rest.id === 'string' ? rest.id : `field-${name}-${++fields}`));
  return (
    <div class={wide ? 'field wide' : 'field'}>
      <label for={id}>{label}</label>
      <input id={id} name={name} type={type} {...rest} />
    </div>
  );
}
