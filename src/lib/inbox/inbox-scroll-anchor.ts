export type InboxScrollAnchor = { id: string; offset: number };

/**
 * Keep the first visible surviving conversation in place. When that row
 * is the one just updated, use the next conversation at the same spot.
 */
export function nextInboxScrollAnchor(
  before: readonly string[],
  after: readonly string[],
  firstVisible: string,
  offset: number,
  updatedId: string | null,
): InboxScrollAnchor | null {
  const index = before.indexOf(firstVisible);
  if (index < 0) return null;
  const available = new Set(after);
  if (firstVisible !== updatedId && available.has(firstVisible)) {
    return { id: firstVisible, offset };
  }
  // Do not follow a moved or removed top row; continue with its successor.
  for (let i = index + 1; i < before.length; i++) {
    if (before[i] !== updatedId && available.has(before[i])) {
      return { id: before[i], offset: Math.max(0, offset) };
    }
  }
  for (let i = index - 1; i >= 0; i--) {
    if (before[i] !== updatedId && available.has(before[i])) {
      return { id: before[i], offset: 0 };
    }
  }
  return null;
}
