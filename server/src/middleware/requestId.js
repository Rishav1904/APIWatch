import crypto from "node:crypto";

export function requestIdMiddleware(req, res, next) {
  const id = req.headers["x-request-id"] || crypto.randomUUID();
  req.id = String(id);
  res.setHeader("X-Request-Id", req.id);
  next();
}
