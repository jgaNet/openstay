/** A narrow no-break space, before « ! ? ; » in French. */
const NARROW = '\u202F';
/** A no-break space, before « : » and inside « guillemets » in French. */
const NO_BREAK = '\u00A0';

/**
 * French words as French sets them: the space before « ! ? ; » is a narrow no-break space, the one before « : » and inside
 * « » a no-break space, so a sign never starts a line on its own (« Bon voyage » then « ! » below it). A space that is not
 * there is not added: only a space already written is made to hold. Our own words only: what a person wrote is never touched.
 */
export function frenchTypography(text: string): string {
  return text
    .replace(/[ \u00A0\u202F]+([!?;])/g, `${NARROW}$1`)
    .replace(/[ \u00A0\u202F]+([:»])/g, `${NO_BREAK}$1`)
    .replace(/«[ \u00A0\u202F]+/g, `«${NO_BREAK}`);
}
