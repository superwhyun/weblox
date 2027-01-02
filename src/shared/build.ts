export const VERSION_PATH = "/api/version";

/** The code that the server process runs. */
export interface Build {
  /** Short git commit. */
  commit: string;
  /** When it was built, in milliseconds. A deployment builds right before it restarts the server. */
  at: number;
}
/** Null when the server runs from source, as it does during development. */
export interface VersionResponse { build: Build | null; }

const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" });

/** Always in Korean time, wherever the player is. */
export const describeBuild = (build: Build | null): string =>
  build ? `버전 ${build.commit} · ${clock.format(build.at)} 업데이트` : "개발 서버";
