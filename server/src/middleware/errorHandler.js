import { ZodError } from "zod";
import { logger } from "../config/logger.js";
import { AppError } from "../utils/errors.js";

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: "ROUTE_NOT_FOUND",
      message: `Route ${req.method} ${req.originalUrl} not found`,
      requestId: req.id,
    },
  });
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid request payload",
        details: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
        requestId: req.id,
      },
    });
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, requestId: req.id }, err.message);
    } else {
      logger.warn({ code: err.code, statusCode: err.statusCode, requestId: req.id }, err.message);
    }
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details || undefined,
        requestId: req.id,
      },
    });
  }

  if (err?.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      error: {
        code: "DUPLICATE_RESOURCE",
        message: "A record with this unique identifier already exists",
        requestId: req.id,
      },
    });
  }

  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      error: {
        code: "FILE_TOO_LARGE",
        message: "Uploaded file exceeds maximum allowed size",
        requestId: req.id,
      },
    });
  }

  logger.error({ err, requestId: req.id }, "Unhandled server error");
  return res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred",
      requestId: req.id,
    },
  });
}
