/** Difficulty choices for the computer opponent. The client only needs the names. */
export const BOT_LEVELS = ["easy", "normal", "hard"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export const BOT_LABELS: Record<BotLevel, string> = { easy: "쉬움", normal: "보통", hard: "어려움" };

/** Seat id of the computer opponent. Real session ids are random and longer. */
export const BOT_ID = "bot";

export const isBotLevel = (value: unknown): value is BotLevel => BOT_LEVELS.includes(value as BotLevel);
