/** A rough content estimate, independent of chunk boundaries. This is never billed usage. */
export function outputUnits(text: string): number {
  let units = 0
  for (const character of text) units += character.codePointAt(0)! <= 0x7f ? 1 : 4
  return units
}
