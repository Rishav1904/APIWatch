import { query } from "../config/database.js";
import { ValidationError } from "../utils/errors.js";
import { executeSingleHttpProbe } from "../scheduler/httpProbe.js";

export async function executeTestRequest(req, res, next) {
  try {
    const { url, method, headers, queryParams, body, bodyMode, authType, authConfig, timeoutMs } = req.body;

    let bodyToSend = null;
    if (!["GET", "HEAD"].includes(method) && bodyMode !== "none" && body) {
      if (bodyMode === "json") {
        try {
          JSON.parse(body);
        } catch {
          throw new ValidationError("Request body is not valid JSON");
        }
      }
      bodyToSend = body;
    }

    const result = await executeSingleHttpProbe({
      url,
      method,
      queryParams,
      headers,
      body: bodyToSend,
      authType,
      authConfig,
      expectedStatusCodes: [200, 201, 202, 204],
      timeoutMs,
      maxLatencyMs: timeoutMs,
      captureBody: true,
    });

    // Store sanitized test history (strip secret header values)
    const safeHeaders = headers.map((h) => ({
      key: h.key,
      value: h.isSecret ? "••••••" : h.value,
      isSecret: Boolean(h.isSecret),
    }));

    await query(
      `INSERT INTO api_test_history (
        workspace_id, user_id, method, url, headers_json, query_params_json,
        body, auth_type, status_code, response_time_ms, response_size_bytes, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.workspaceId,
        req.user.id,
        method,
        url,
        JSON.stringify(safeHeaders),
        JSON.stringify(queryParams),
        bodyToSend ? bodyToSend.slice(0, 4000) : null,
        authType,
        result.statusCode,
        result.responseTimeMs,
        result.responseSizeBytes || 0,
        result.errorMessage || null,
      ],
    );

    let formattedJson = null;
    let isJson = false;
    if (result.responseBody) {
      try {
        const parsed = JSON.parse(result.responseBody);
        formattedJson = JSON.stringify(parsed, null, 2);
        isJson = true;
      } catch {
        // plain text / raw response
      }
    }

    res.json({
      statusCode: result.statusCode,
      responseTimeMs: result.responseTimeMs,
      responseSizeBytes: result.responseSizeBytes,
      responseHeaders: result.responseHeaders || {},
      rawBody: result.responseBody || "",
      formattedJson,
      isJson,
      truncated: result.truncated,
      errorCategory: result.errorCategory,
      errorMessage: result.errorMessage,
    });
  } catch (err) {
    next(err);
  }
}

export async function listTestHistory(req, res, next) {
  try {
    const items = await query(
      `SELECT * FROM api_test_history
       WHERE workspace_id = ? AND user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.workspaceId, req.user.id],
    );
    res.json({ items });
  } catch (err) {
    next(err);
  }
}

export async function clearTestHistory(req, res, next) {
  try {
    await query("DELETE FROM api_test_history WHERE workspace_id = ? AND user_id = ?", [
      req.workspaceId,
      req.user.id,
    ]);
    res.json({ message: "Test history cleared" });
  } catch (err) {
    next(err);
  }
}
