// Keyboard stepping through planes: ↓ or . moves one plane deeper, ↑ or , one
// plane back, Shift moves ten, Home and End jump to the ends.

/** The new plane index for `key`, or null when the key does not step. */
export function stepFor(key: string, shift: boolean, index: number, length: number): number | null {
  const last = Math.max(0, length - 1);
  const n = shift ? 10 : 1;
  const clamp = (i: number) => Math.min(last, Math.max(0, i));
  switch (key) {
    case "ArrowDown":
    case ".":
    case ">":
      return clamp(index + n);
    case "ArrowUp":
    case ",":
    case "<":
      return clamp(index - n);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}
