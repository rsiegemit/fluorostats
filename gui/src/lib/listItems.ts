// The one encoding of a list-valued command option ("A, B, C": --order, --plot-order, the
// GROUP=#RRGGBB items of --colors), as the library reads it (src/fluorostats/items.py).
// Items are separated by commas; an item in double quotes is taken as written, so a
// condition named "4 h, early" survives; a quote inside it is doubled, as in a CSV file.

const QUOTE = '"';

/** `name` as one item of a list option: quoted when it holds a comma or a quote, or starts or ends with a space. */
export const listItem = (name: string): string => (/[,"]/.test(name) || name !== name.trim() ? `${QUOTE}${name.replaceAll(QUOTE, QUOTE + QUOTE)}${QUOTE}` : name);

/** `names` as a list option's value, which `splitItems` (and the library) read back as `names`. */
export const joinItems = (names: readonly string[]): string => names.map(listItem).join(", ");

/** The quoted item opening at `text[start]`, and the index just past its close. */
function quoted(text: string, start: number): [string, number] {
  let out = "";
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === QUOTE) {
      if (text[i + 1] === QUOTE) {
        out += QUOTE;
        i += 2;
        continue;
      }
      return [out, i + 1];
    }
    out += text[i];
    i += 1;
  }
  return [out, i];
}

/** A list option's items, in order, empty ones left out: `items.split_items` in the library. */
export function splitItems(given: unknown): string[] {
  const text = String(given ?? "").replace(/\r?\n/g, " ");
  const items: string[] = [];
  let i = 0;
  while (i <= text.length) {
    const start = text.length - text.slice(i).replace(/^ +/, "").length;
    let end: number;
    let item: string;
    if (text[start] === QUOTE) {
      const [inside, after] = quoted(text, start);
      end = text.indexOf(",", after);
      if (end < 0) end = text.length;
      item = inside + text.slice(after, end).trimEnd();
    } else {
      end = text.indexOf(",", i);
      if (end < 0) end = text.length;
      item = text.slice(i, end).trim();
    }
    if (item) items.push(item);
    i = end + 1;
  }
  return items;
}
