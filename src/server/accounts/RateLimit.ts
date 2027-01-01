/** Allows a fixed number of events per key in each time window. */
export class RateLimit {
  private counts = new Map<string, number>();
  private windowEnds = 0;

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  allow(key: string, now = Date.now()): boolean {
    if (now >= this.windowEnds) {
      this.counts = new Map();
      this.windowEnds = now + this.windowMs;
    }
    const used = this.counts.get(key) ?? 0;
    if (used >= this.limit) { return false; }
    this.counts.set(key, used + 1);
    return true;
  }
}
