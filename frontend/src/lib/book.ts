const COVERS: [string, string][] = [
  ['light-dark(#1b1b1f, #3b3b45)', '#f5c93b'],
  ['#c8231b', '#fff'],
  ['#f5c93b', '#141417'],
  ['#f7f7f9', '#141417'],
  ['light-dark(#55555e, #6b6b77)', '#fff'],
];

/** The same course always gets the same cover, on the shelf and in the lists. */
export function bookColours(courseCode: string): [string, string] {
  let sum = 0;
  for (const char of courseCode) sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  return COVERS[sum % COVERS.length];
}
