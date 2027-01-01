import { MetanomicError, type Metanomic } from "@metanomic/game-sdk";
import { exactCoins } from "../../shared/rewards.ts";
import type { RewardLedger } from "./RewardLedger.ts";

/** The part of the reward server's client that is used here. */
export interface Bank {
  rewards: Pick<Metanomic["rewards"], "create">;
  operations: Pick<Metanomic["operations"], "get">;
}

const INTERVAL_MS = 15_000;
const NOT_FOUND = 404;
const UNPROCESSABLE = 422;

/** The server said no to this very request, and asking again cannot change that. */
const isRefused = (error: unknown): error is MetanomicError =>
  error instanceof MetanomicError && (error.status === UNPROCESSABLE || error.code === "BUSINESS_REFERENCE_CONFLICT");

/**
 * Sends what the ledger owes and follows each payment to its end. All progress is in the database,
 * so after a crash or a lost answer it just carries on. The same reference is never paid twice.
 */
export class RewardPayer {
  private lastProblem = "";

  constructor(private readonly ledger: RewardLedger, private readonly bank: Bank) {}

  start(): void {
    const loop = async (): Promise<void> => {
      await this.tick();
      setTimeout(loop, INTERVAL_MS).unref();
    };
    void loop();
  }

  async tick(): Promise<void> {
    try {
      const lost = await this.follow();
      await this.send();
      this.report(lost.length > 0 ? `the reward server does not know ${lost.join(", ")}` : "");
    } catch (error) {
      // An empty budget, a wrong key, or no network. Everything stays in line for the next round.
      this.report(error instanceof MetanomicError ? `${error.code}: ${error.message}` : String(error));
    }
  }

  /** Says each problem once, not every few seconds. */
  private report(problem: string): void {
    if (problem && problem !== this.lastProblem) { console.error("[rewards] waiting:", problem); }
    this.lastProblem = problem;
  }

  /** Returns the references that the server has no record of. They must not hold up the others. */
  private async follow(): Promise<string[]> {
    const lost: string[] = [];
    for (const { ref, operationId } of this.ledger.open("accepted")) {
      const operation = await this.bank.operations.get(operationId!).catch((error: unknown) => {
        if (error instanceof MetanomicError && error.status === NOT_FOUND) { return null; }
        throw error;
      });
      if (!operation) { lost.push(ref); continue; }
      const { status, error } = operation;
      if (status === "FINALIZED") { this.ledger.close(ref, "paid"); }
      if (status === "FAILED") { this.fail(ref, error ?? "failed on the blockchain"); }
    }
    return lost;
  }

  private async send(): Promise<void> {
    for (const { ref, wallet, micros } of this.ledger.open("pending")) {
      try {
        const { operationId } = await this.bank.rewards.create({ recipient: wallet, amount: exactCoins(micros), rewardRef: ref });
        this.ledger.accept(ref, operationId);
      } catch (error) {
        if (!isRefused(error)) { throw error; }
        this.fail(ref, `${error.code}: ${error.message}`);
      }
    }
  }

  private fail(ref: string, reason: string): void {
    console.error(`[rewards] ${ref} not paid: ${reason}`);
    this.ledger.close(ref, "failed", reason);
  }
}
