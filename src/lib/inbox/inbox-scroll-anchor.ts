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

/** Chat rows are laid out vertically; locate the first visible one without
 * measuring every row above it on each background reorder. */
export function firstVisibleRowIndex(count:number, bottomIsVisible:(index:number)=>boolean):number {
  let low=0,high=count;
  while(low<high){
    const mid=low+Math.floor((high-low)/2);
    if(bottomIsVisible(mid))high=mid;else low=mid+1;
  }
  return low<count?low:-1;
}
