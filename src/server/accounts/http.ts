import type { ErrorRequestHandler, Request, Response } from "express";
import type { LoginProblem } from "../../shared/login.ts";

const BAD_REQUEST = 400;
const SERVER_ERROR = 500;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const STATUS: Record<LoginProblem, number> = {
  badAddress: 400, badId: 400, badPassword: 400, badSignature: 401, wrongPassword: 401, originNotAllowed: 403,
  noAccount: 404, otherWallet: 409, idTaken: 409, tooMany: 429,
};

export const refuse = (res: Response, problem: LoginProblem): void => { res.status(STATUS[problem]).json({ error: problem }); };

export const tokenOf = (req: Request): string => /^Bearer (\S+)$/.exec(req.get("authorization") ?? "")?.[1] ?? "";

/**
 * Who is asking, for counting attempts. Behind a Cloudflare tunnel every connection comes from this computer,
 * and the header names the real visitor. Anyone connecting directly could make that header up, so it is ignored then.
 */
export function visitorOf(req: Request): string {
  const peer = req.socket.remoteAddress ?? "";
  return (LOOPBACK.has(peer) && req.get("cf-connecting-ip")) || peer;
}

export const onError: ErrorRequestHandler = (error, _req, res, _next) => {
  const status = Number(error?.status);
  const isClientFault = status >= BAD_REQUEST && status < SERVER_ERROR;
  if (!isClientFault) { console.error("[accounts]", error); }
  res.status(isClientFault ? status : SERVER_ERROR).json({ error: isClientFault ? "bad request" : "server error" });
};
