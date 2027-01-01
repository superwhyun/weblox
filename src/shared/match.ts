import {
  COUNTDOWN_SECONDS, FORFEIT_SECONDS, ROUND_END_SECONDS, ROUND_SECONDS, ROUNDS_TO_WIN, TICK_RATE,
} from "./constants.ts";

export type Phase = "waiting" | "countdown" | "live" | "roundEnd" | "matchEnd";
export type Team = 0 | 1;
/** -1 stands for a draw, or for no winner yet. */
export type Winner = Team | -1;

export interface Match {
  phase: Phase;
  ticksLeft: number;
  round: number;
  scores: readonly [number, number];
  winner: Winner;
  forfeit: boolean;
}

/** HP per team, or null for an empty seat. Zero means dead. */
export type Seats = readonly [number | null, number | null];

const seconds = (s: number): number => s * TICK_RATE;

export const newMatch = (): Match =>
  ({ phase: "waiting", ticksLeft: 0, round: 0, scores: [0, 0], winner: -1, forfeit: false });

const startRound = (m: Match): Match =>
  ({ ...m, phase: "countdown", ticksLeft: seconds(COUNTDOWN_SECONDS), round: m.round + 1, winner: -1 });

export const startMatch = (): Match => startRound(newMatch());

/** The team that has won enough rounds, or null while the match is still open. */
export function matchWinner({ scores }: Match): Team | null {
  if (Math.max(...scores) < ROUNDS_TO_WIN) { return null; }
  return scores[0] > scores[1] ? 0 : 1;
}

/** Fighting has started and nobody has won yet. Leaving now counts as a loss. */
export const isContested = (m: Match): boolean =>
  matchWinner(m) === null && (m.phase === "live" || m.phase === "roundEnd" || (m.phase === "countdown" && m.round > 1));

/** The remaining player takes the match when the opponent leaves for good. */
export const forfeitTo = (m: Match, winner: Team): Match =>
  ({ ...m, phase: "matchEnd", ticksLeft: seconds(FORFEIT_SECONDS), winner, forfeit: true });

function finishRound(m: Match, winner: Winner): Match {
  const scores: [number, number] = [m.scores[0], m.scores[1]];
  if (winner !== -1) { scores[winner]++; }
  return { ...m, phase: "roundEnd", ticksLeft: seconds(ROUND_END_SECONDS), scores, winner };
}

/** Advances the match by one tick. Returns a new object whenever anything changed. */
export function advanceMatch(m: Match, seats: Seats): Match {
  const [a, b] = seats;
  const full = a !== null && b !== null;
  const ticksLeft = Math.max(0, m.ticksLeft - 1);

  switch (m.phase) {
    case "waiting":
      return full ? startMatch() : m;
    case "countdown":
      return ticksLeft > 0 ? { ...m, ticksLeft } : { ...m, phase: "live", ticksLeft: seconds(ROUND_SECONDS) };
    case "live": {
      const hpA = a ?? 0;
      const hpB = b ?? 0;
      if (hpA > 0 && hpB > 0 && ticksLeft > 0) { return { ...m, ticksLeft }; }
      // Covers a kill, a double kill, and a timeout: whoever has more HP left wins.
      return finishRound(m, hpA === hpB ? -1 : hpA > hpB ? 0 : 1);
    }
    case "roundEnd":
      if (ticksLeft > 0) { return { ...m, ticksLeft }; }
      return matchWinner(m) !== null ? { ...m, phase: "matchEnd", ticksLeft: 0 } : startRound(m);
    case "matchEnd":
      if (!m.forfeit) { return m; }
      return ticksLeft > 0 ? { ...m, ticksLeft } : newMatch();
  }
}
