const COVERS: [string, string][] = [
  ['#1b1b1f', '#f5c93b'],
  ['#c8231b', '#fff'],
  ['#f5c93b', '#141417'],
  ['#f7f7f9', '#141417'],
  ['#55555e', '#fff'],
];

/** The same course always gets the same cover, on the shelf and in the lists. */
export function bookColours(courseCode: string): [string, string] {
  let sum = 0;
  for (const char of courseCode) sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  return COVERS[sum % COVERS.length];
}
