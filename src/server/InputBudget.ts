/** Longest burst a client may catch up on after a stall, in ticks (a quarter second at 60 Hz). */
const MAX_CREDIT = 15;
/** Slightly over one per tick, so a client clock that runs a little fast never builds up a backlog. */
const CREDIT_PER_TICK = 1.02;

/** Caps how many inputs a client may have simulated, so sending faster does not mean moving faster. */
export class InputBudget {
  private credit = MAX_CREDIT;

  refill(): void {
    this.credit = Math.min(MAX_CREDIT, this.credit + CREDIT_PER_TICK);
  }

  trySpend(): boolean {
    if (this.credit < 1) { return false; }
    this.credit -= 1;
    return true;
  }
}
