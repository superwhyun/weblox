import type { RatingMessage, UnrankedReason } from "../../shared/accounts.ts";
import type { BotLevel } from "../../shared/bots.ts";
import type { Team } from "../../shared/match.ts";
import { REWARD_RULES } from "../../shared/rewards.ts";
import type { Account, AccountStore } from "./AccountStore.ts";

interface Seat { sessionId: string; team: Team; accountId: number | null; }
export interface Outcome { winner: Team; scores: readonly [number, number]; forfeit: boolean; }

/** Remembers which account sits where in one room, and turns a decided match into a ranking result. */
export class RankedSeats {
  private seats: readonly Seat[] = [];
  private bot: BotLevel | null = null;

  constructor(private readonly store: AccountStore) {}

  join(sessionId: string, team: Team, account: Account | null): void {
    this.seats = [...this.seats, { sessionId, team, accountId: account?.id ?? null }];
  }

  playAgainst(bot: BotLevel): void { this.bot = bot; }

  leave(sessionId: string): void { this.seats = this.seats.filter((s) => s.sessionId !== sessionId); }

  /** Returns what to tell each player. Games against the computer never change the ranking. */
  settle({ winner, scores, forfeit }: Outcome): Map<string, RatingMessage> {
    if (this.bot) { return this.settleBotGame(this.bot, winner); }
    const won = this.seats.find((s) => s.team === winner);
    const lost = this.seats.find((s) => s.team !== winner);
    if (!won || !lost) { return new Map(); }
    const unranked = (reason: UnrankedReason): Map<string, RatingMessage> =>
      new Map([won, lost].map((s) => [s.sessionId, { ranked: false, reason }]));

    if (won.accountId === null || lost.accountId === null) { return unranked("guest"); }
    if (won.accountId === lost.accountId) { return unranked("sameAccount"); }
    try {
      const saved = this.store.record({
        winnerId: won.accountId, loserId: lost.accountId,
        winnerScore: scores[won.team], loserScore: scores[lost.team], forfeit,
      });
      return new Map<string, RatingMessage>([
        [won.sessionId, { ranked: true, rating: saved.winner.rating, delta: saved.points, reward: saved.reward }],
        [lost.sessionId, { ranked: true, rating: saved.loser.rating, delta: -saved.points }],
      ]);
    } catch (error) {
      // A database problem must not stop the room.
      console.error("[accounts] match not recorded:", error);
      return unranked("error");
    }
  }

  private settleBotGame(bot: BotLevel, winner: Team): Map<string, RatingMessage> {
    const won = this.seats.find((s) => s.team === winner);
    if (!won || won.accountId === null || bot !== REWARD_RULES.botLevel) { return new Map(); }
    try {
      const reward = this.store.rewardBotWin(won.accountId);
      return new Map(reward && [[won.sessionId, { ranked: false, reason: "computer", reward }]]);
    } catch (error) {
      console.error("[accounts] reward not recorded:", error);
      return new Map([[won.sessionId, { ranked: false, reason: "error" }]]);
    }
  }
}
