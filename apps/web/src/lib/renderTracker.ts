/**
 * Counts component renders by id. Disabled (a no-op) unless a test turns it on.
 * The render-isolation tests use it to prove that a price tick re-renders only
 * the cell whose value changed.
 */
export const renderTracker = {
  enabled: false,
  counts: new Map<string, number>(),
  track(id: string): void {
    if (!this.enabled) return;
    this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
  },
  reset(): void {
    this.counts.clear();
  },
};
