// French typography on the site (typo/typo.mjs): the space before ! ? ; : » and after « holds, in a page's text, the words of
// its attributes and its scripts' French strings; code, a time, an address and an English string stay as they are. `yarn test:site`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frenchTypography, typesetPage, typesetScript } from '../../typo/typo.mjs';

const N = '\u202F';
const B = '\u00A0';

test('a sign keeps its word: a narrow no-break space before ! ? ;, a no-break space before : and inside « »', () => {
  assert.equal(frenchTypography('Bon voyage !'), `Bon voyage${N}!`);
  assert.equal(frenchTypography('Où ? Quand ; « oui » : non'), `Où${N}? Quand${N}; «${B}oui${B}»${B}: non`);
  assert.equal(frenchTypography('à 10:00, https://akoste.test/?api=1'), 'à 10:00, https://akoste.test/?api=1');
});

test('a page: its text and said attributes are set, its code is not', () => {
  const page = `<p title="Aide : ici">Merci !</p><pre>a ? b : c</pre><code>x ? y : z</code><style>a :hover{}</style>
<script>window.AKOSTE_UI = {"saved": "Enregistré !", "sep": " : "};</script>`;
  assert.equal(
    typesetPage(page),
    `<p title="Aide${B}: ici">Merci${N}!</p><pre>a ? b : c</pre><code>x ? y : z</code><style>a :hover{}</style>
<script>window.AKOSTE_UI = {"saved": "Enregistré${N}!", "sep": " : "};</script>`,
  );
});

test('a script: its French strings are set; its code, comments, regular expressions and English strings are not', () => {
  const script = `const a = x ? 'Copié : ' : 'Copied: '; // une note : ici
const re = /a : b/; const t = \`Vous avez \${n} messages !\`; const en = 'Done: yes?';`;
  assert.equal(
    typesetScript(script),
    `const a = x ? 'Copié${B}: ' : 'Copied: '; // une note : ici
const re = /a : b/; const t = \`Vous avez \${n} messages${N}!\`; const en = 'Done: yes?';`,
  );
});
