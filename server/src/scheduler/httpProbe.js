import { env } from "../config/env.js";
import { decryptSecret, safeJsonParse } from "../utils/crypto.js";
import { validateOutboundUrl } from "../utils/ssrfGuard.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyNetworkError(err) {
  if (err?.name === "TimeoutError" || err?.name === "AbortError") {
    return { category: "TIMEOUT", message: "Request timed out" };
  }
  const code = err?.cause?.code || err?.code || "";
  if (["ENOTFOUND", "EAI_AGAIN"].includes(code)) {
    return { category: "DNS_FAILURE", message: `DNS resolution failed (${code})` };
  }
  if (["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH"].includes(code)) {
    return { category: "CONNECTION_FAILURE", message: `Connection error (${code})` };
  }
  if (String(code).includes("CERT") || String(code).includes("TLS") || String(err?.message).includes("certificate")) {
    return { category: "TLS_ERROR", message: `TLS/Certificate error (${code || "TLS"})` };
  }
  if (err?.code === "SSRF_BLOCKED") {
    return { category: "SSRF_BLOCKED", message: err.message };
  }
  return { category: "CONNECTION_FAILURE", message: err?.message?.slice(0, 300) || "Network request failed" };
}

function classifyHttpStatus(statusCode, expectedCodes) {
  if (expectedCodes.includes(statusCode)) return null;
  if (statusCode >= 500) return "HTTP_5XX";
  if (statusCode >= 400) return "HTTP_4XX";
  return "UNEXPECTED_STATUS";
}

function buildTargetUrl(baseUrl, queryParams = [], authType = "NONE", authConfig = null) {
  const url = new URL(baseUrl);
  for (const qp of queryParams) {
    if (qp?.key) url.searchParams.append(qp.key, qp.value ?? "");
  }
  if (authType === "API_KEY" && authConfig?.in === "query" && authConfig?.key && authConfig?.value) {
    url.searchParams.set(authConfig.key, authConfig.value);
  }
  return url.toString();
}

function buildHeaders(headerRows = [], authType = "NONE", authConfig = null, body = null) {
  const headers = {
    "User-Agent": "APIWatch-Monitor/2.0",
    Accept: "application/json, text/plain, */*",
  };

  for (const h of headerRows) {
    const key = h.header_key || h.key;
    if (!key) continue;
    const val = h.is_secret || h.isSecret
      ? (h.encrypted_value ? decryptSecret(h.encrypted_value) : h.value)
      : (h.header_value ?? h.value);
    if (val !== null && val !== undefined) {
      headers[key] = String(val);
    }
  }

  if (authType === "BEARER" && authConfig?.token) {
    headers.Authorization = `Bearer ${authConfig.token}`;
  } else if (authType === "API_KEY" && (!authConfig?.in || authConfig?.in === "header") && authConfig?.key && authConfig?.value) {
    headers[authConfig.key] = authConfig.value;
  } else if (authType === "BASIC" && authConfig?.username !== undefined) {
    const encoded = Buffer.from(`${authConfig.username}:${authConfig.password || ""}`).toString("base64");
    headers.Authorization = `Basic ${encoded}`;
  }

  if (body && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
    headers["Content-Type"] = "application/json";
  }

  return headers;
}

async function readLimitedBody(response, maxBytes) {
  if (!response.body) return { text: "", bytes: 0, truncated: false };
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        truncated = true;
        const allowedSlice = value.slice(0, Math.max(0, value.byteLength - (totalBytes - maxBytes)));
        if (allowedSlice.byteLength > 0) chunks.push(allowedSlice);
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
  }

  const text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  return { text, bytes: Math.min(totalBytes, maxBytes), truncated };
}

export async function executeSingleHttpProbe({
  url,
  method = "GET",
  queryParams = [],
  headers: headerRows = [],
  body = null,
  authType = "NONE",
  authConfig = null,
  expectedStatusCodes = [200],
  timeoutMs = 5000,
  maxLatencyMs = 1500,
  captureBody = false,
}) {
  const fullUrl = buildTargetUrl(url, queryParams, authType, authConfig);
  const ssrf = await validateOutboundUrl(fullUrl);
  const reqHeaders = buildHeaders(headerRows, authType, authConfig, body);

  const fetchOpts = {
    method,
    headers: reqHeaders,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  };

  if (body && !["GET", "HEAD"].includes(method)) {
    fetchOpts.body = body;
  }

  const start = performance.now();
  try {
    const response = await fetch(ssrf.normalizedUrl, fetchOpts);
    const { text, bytes, truncated } = await readLimitedBody(
      response,
      env.monitoring.maxResponseBytes,
    );
    const responseTimeMs = Math.round(performance.now() - start);
    const statusCode = response.status;

    if (statusCode >= 300 && statusCode < 400) {
      return {
        statusCode,
        responseTimeMs,
        responseSizeBytes: bytes,
        isSuccess: expectedStatusCodes.includes(statusCode),
        isDegraded: false,
        errorCategory: expectedStatusCodes.includes(statusCode) ? null : "REDIRECT_BLOCKED",
        errorMessage: expectedStatusCodes.includes(statusCode)
          ? null
          : `Redirect response (HTTP ${statusCode}) blocked by SSRF policy`,
        responseHeaders: captureBody ? Object.fromEntries(response.headers.entries()) : undefined,
        responseBody: captureBody ? text : undefined,
        truncated,
      };
    }

    let errorCategory = classifyHttpStatus(statusCode, expectedStatusCodes);
    let errorMessage = errorCategory ? `Unexpected HTTP status ${statusCode}` : null;

    // Detect malformed JSON when server declares application/json
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (!errorCategory && contentType.includes("application/json") && text.trim().length > 0 && method !== "HEAD") {
      try {
        JSON.parse(text);
      } catch {
        errorCategory = "INVALID_RESPONSE";
        errorMessage = "Response declared application/json but returned malformed JSON";
      }
    }

    const isSuccess = !errorCategory;
    const isDegraded = isSuccess && responseTimeMs > maxLatencyMs;

    return {
      statusCode,
      responseTimeMs,
      responseSizeBytes: bytes,
      isSuccess,
      isDegraded,
      errorCategory,
      errorMessage,
      responseHeaders: captureBody ? Object.fromEntries(response.headers.entries()) : undefined,
      responseBody: captureBody ? text : undefined,
      truncated,
    };
  } catch (err) {
    const responseTimeMs = Math.round(performance.now() - start);
    const { category, message } = classifyNetworkError(err);
    return {
      statusCode: null,
      responseTimeMs,
      responseSizeBytes: 0,
      isSuccess: false,
      isDegraded: false,
      errorCategory: category,
      errorMessage: message,
      responseHeaders: undefined,
      responseBody: undefined,
      truncated: false,
    };
  }
}

export async function probeEndpointWithRetries(endpoint, headerRows = []) {
  const expectedStatusCodes = safeJsonParse(endpoint.expected_status_codes_json, [200]);
  const queryParams = safeJsonParse(endpoint.query_params_json, []);
  const authConfig = endpoint.auth_config_encrypted
    ? safeJsonParse(decryptSecret(endpoint.auth_config_encrypted), null)
    : null;

  const maxRetries = Math.min(5, Math.max(0, Number(endpoint.retry_count) || 0));
  let attempt = 0;
  let lastResult = null;

  while (attempt <= maxRetries) {
    lastResult = await executeSingleHttpProbe({
      url: endpoint.url,
      method: endpoint.method,
      queryParams,
      headers: headerRows,
      body: endpoint.request_body,
      authType: endpoint.auth_type,
      authConfig,
      expectedStatusCodes,
      timeoutMs: endpoint.timeout_ms || 5000,
      maxLatencyMs: endpoint.max_latency_ms || 1500,
      captureBody: false,
    });

    if (lastResult.isSuccess) {
      return { ...lastResult, retryCount: attempt };
    }

    if (lastResult.errorCategory === "SSRF_BLOCKED") {
      return { ...lastResult, retryCount: attempt };
    }

    attempt += 1;
    if (attempt <= maxRetries) {
      const backoffMs = Math.min(2000, 200 * 2 ** (attempt - 1));
      await sleep(backoffMs);
    }
  }

  return { ...lastResult, retryCount: maxRetries };
}
