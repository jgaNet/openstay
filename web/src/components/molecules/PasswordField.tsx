import { useState } from 'preact/hooks';

import { words } from '@web/lib/akoste';

type Props = {
  id: string;
  name: string;
  autoComplete: string;
  minLength?: number; /** The button's word while the password is hidden, as the page writes it. */
  label: string;
  wired?: boolean;
};

/** A password and the button that shows it as text and hides it again (the site's `.pw`); with no API, the button does nothing. */
export function PasswordField({ id, name, autoComplete, minLength, label, wired = true }: Props) {
  const [shown, setShown] = useState(false);
  const T = words();
  return (
    <div class="pw">
      <input
        id={id}
        name={name}
        type={shown ? 'text' : 'password'}
        autocomplete={autoComplete}
        required
        minLength={minLength}
      />
      <button type="button" onClick={wired ? () => setShown(!shown) : undefined}>
        {shown ? T.hide : label}
      </button>
    </div>
  );
}
