/**
 * Tree views only report plain clicks (each one runs the item's command),
 * so a double click is two clicks on the same item within a short window.
 */
export class DoubleClickDetector {
  private last?: { key: string; at: number };

  constructor(
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** True when this click completes a double click; the next click starts over. */
  click(key: string): boolean {
    const t = this.now();
    const isDouble = !!this.last && this.last.key === key && t - this.last.at <= this.windowMs;
    this.last = isDouble ? undefined : { key, at: t };
    return isDouble;
  }
}

/**
 * Remembers when an item command last ran. A plain click changes the selection and
 * runs the command; a Ctrl+click only toggles the selection and runs nothing.
 */
export class ClickLog {
  private lastAt?: number;

  constructor(private readonly now: () => number = Date.now) {}

  record(): void {
    this.lastAt = this.now();
  }

  clickedNear(at: number, windowMs: number): boolean {
    return this.lastAt !== undefined && Math.abs(this.lastAt - at) <= windowMs;
  }
}

/**
 * The one item a Ctrl+click added to the selection. Removals are ignored: Escape and
 * a refresh that drops vanished items shrink the selection without any click.
 * Undefined for replaced selections (plain clicks) and range selections.
 */
export function singleAddition(previous: readonly string[], next: readonly string[]): string | undefined {
  if (next.length !== previous.length + 1) return undefined;
  if (!previous.every(id => next.includes(id))) return undefined;
  const before = new Set(previous);
  return next.find(id => !before.has(id));
}
