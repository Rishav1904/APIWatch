import { env } from "../config/env.js";
import { ForbiddenError } from "../utils/errors.js";

/**
 * Protects cookie-authenticated endpoints (refresh/logout) and mutating requests
 * via Origin/Referer validation plus custom X-Requested-With or double-submit CSRF check.
 */
export function csrfProtection(req, _res, next) {
  const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
  if (safeMethods.has(req.method)) return next();

  // Origin check when Origin header is present (browser requests)
  const origin = req.headers.origin;
  if (origin) {
    const allowed = new Set([...env.corsOrigins, env.clientUrl, `http://localhost:${env.port}`, `http://127.0.0.1:${env.port}`]);
    if (!allowed.has(origin)) {
      return next(new ForbiddenError("Cross-origin request blocked by CSRF protection"));
    }
  }

  // For cookie-only endpoints (refresh/logout), enforce CSRF header or double-submit cookie
  const cookieToken = req.cookies?.apiwatch_csrf;
  const headerToken = req.headers["x-csrf-token"];
  if (cookieToken && headerToken && cookieToken !== headerToken) {
    return next(new ForbiddenError("Invalid CSRF token"));
  }

  // If request uses refresh cookie without Authorization Bearer, require X-Requested-With or X-CSRF-Token
  if (!req.headers.authorization && req.cookies?.apiwatch_refresh) {
    if (!headerToken && req.headers["x-requested-with"] !== "APIWatch") {
      return next(new ForbiddenError("Missing CSRF protection header"));
    }
  }

  return next();
}
