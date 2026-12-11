/** Picking the active summary card again clears the filter. */
export function nextFilter(current: string, picked: string): string {
  return current === picked ? 'all' : picked;
}
