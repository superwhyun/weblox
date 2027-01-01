export const START_RATING = 1000;
/** The most points one match can move. */
const K = 32;
const SCALE = 400;

/** Points the winner takes from the loser. Beating a stronger player pays more. */
export function eloGain(winnerRating: number, loserRating: number): number {
  const expected = 1 / (1 + 10 ** ((loserRating - winnerRating) / SCALE));
  return Math.max(1, Math.round(K * (1 - expected)));
}
