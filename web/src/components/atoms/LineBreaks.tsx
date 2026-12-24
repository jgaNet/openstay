/** A text written on several lines, its line breaks drawn (`<br>`), the text never read as markup. */
export function LineBreaks({ text }: { text: string }) {
  const lines = String(text ?? '').split('\n');
  return (
    <>
      {lines.map((line, i) => (
        <>
          {i > 0 && <br />}
          {line}
        </>
      ))}
    </>
  );
}
