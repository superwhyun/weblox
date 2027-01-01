import type { ErrorRequestHandler, Request } from "express";

const BAD_REQUEST = 400;
const SERVER_ERROR = 500;

export const tokenOf = (req: Request): string => /^Bearer (\S+)$/.exec(req.get("authorization") ?? "")?.[1] ?? "";

export const onError: ErrorRequestHandler = (error, _req, res, _next) => {
  const status = Number(error?.status);
  const isClientFault = status >= BAD_REQUEST && status < SERVER_ERROR;
  if (!isClientFault) { console.error("[accounts]", error); }
  res.status(isClientFault ? status : SERVER_ERROR).json({ error: isClientFault ? "bad request" : "server error" });
};
