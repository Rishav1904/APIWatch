import dns from "node:dns/promises";
import net from "node:net";
import { env } from "../config/env.js";
import { SsrfBlockedError } from "./errors.js";

const BLOCKED_PORTS = new Set([
  20, 21, 22, 23, 25, 53, 67, 68, 69, 110, 111, 123, 135, 137, 138, 139, 143,
  161, 389, 445, 465, 514, 587, 636, 993, 995, 1080, 1433, 1521, 2049, 2375,
  2376, 3306, 3389, 5432, 5900, 6379, 8000, 9000, 9200, 11211, 27017,
]);

function ipv4ToInt(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inCidr4(ipInt, base, maskBits) {
  const baseInt = ipv4ToInt(base);
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const clean = ip.split("%")[0].toLowerCase();

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (clean.startsWith("::ffff:")) {
    const v4 = clean.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIp(v4);
  }

  if (net.isIPv4(clean)) {
    const num = ipv4ToInt(clean);
    if (num === null) return true;
    const blockedRanges = [
      ["0.0.0.0", 8],
      ["10.0.0.0", 8],
      ["100.64.0.0", 10], // CGNAT
      ["127.0.0.0", 8], // Loopback
      ["169.254.0.0", 16], // Link-local & cloud metadata 169.254.169.254
      ["172.16.0.0", 12],
      ["192.0.0.0", 24],
      ["192.0.2.0", 24],
      ["192.168.0.0", 16],
      ["198.18.0.0", 15],
      ["198.51.100.0", 24],
      ["203.0.113.0", 24],
      ["224.0.0.0", 4], // Multicast
      ["240.0.0.0", 4], // Reserved
    ];
    return blockedRanges.some(([base, bits]) => inCidr4(num, base, bits));
  }

  if (net.isIPv6(clean)) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) {
      return true;
    }
    if (clean.startsWith("ff")) return true; // Multicast
    return false;
  }

  return true;
}

export function isControlledDemoUrl(parsedUrl) {
  if (!env.demoMode || !env.allowDemoLocalhost) return false;
  try {
    const demo = new URL(env.demoApiUrl);
    const allowedDemoHosts = new Set([demo.hostname, "127.0.0.1", "localhost", "demo-api"]);
    const demoPort = demo.port || (demo.protocol === "https:" ? "443" : "80");
    const targetPort = parsedUrl.port || (parsedUrl.protocol === "https:" ? "443" : "80");
    return (
      parsedUrl.protocol === demo.protocol &&
      allowedDemoHosts.has(parsedUrl.hostname.toLowerCase()) &&
      targetPort === demoPort &&
      parsedUrl.pathname.startsWith("/api/")
    );
  } catch {
    return false;
  }
}

export async function validateOutboundUrl(rawUrl, options = {}) {
  const {
    allowedHosts = env.monitoring.allowedHosts,
    resolveDns = true,
    dnsLookup = dns.lookup,
  } = options;

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError("Invalid URL syntax");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new SsrfBlockedError("Only HTTP and HTTPS protocols are permitted");
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError("URLs containing embedded credentials are not permitted");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new SsrfBlockedError("URL hostname is required");
  }

  // Controlled local demo API bypasses private-IP block ONLY for the isolated demo URL
  if (isControlledDemoUrl(parsed)) {
    return {
      normalizedUrl: parsed.toString(),
      hostname,
      port: Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80)),
      protocol: parsed.protocol,
      isDemoTarget: true,
      resolvedAddresses: ["127.0.0.1"],
    };
  }

  const port = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80));
  if (!Number.isInteger(port) || port < 1 || port > 65535 || BLOCKED_PORTS.has(port)) {
    throw new SsrfBlockedError(`Destination port ${port} is restricted`);
  }

  // In non-demo production/standard mode, block localhost/internal suffixes unless explicitly allowlisted
  const isAllowlisted = allowedHosts.map((h) => h.toLowerCase()).includes(hostname);
  if (
    !isAllowlisted &&
    (hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal"))
  ) {
    throw new SsrfBlockedError(`Hostname ${hostname} is not permitted`);
  }

  if (net.isIP(hostname)) {
    if (!isAllowlisted && isPrivateOrReservedIp(hostname)) {
      throw new SsrfBlockedError("Private, loopback, and reserved IP addresses are blocked");
    }
    return {
      normalizedUrl: parsed.toString(),
      hostname,
      port,
      protocol: parsed.protocol,
      isDemoTarget: false,
      resolvedAddresses: [hostname],
    };
  }

  let resolvedAddresses = [];
  if (resolveDns) {
    let records;
    try {
      records = await dnsLookup(hostname, { all: true, verbatim: true });
    } catch {
      // Fail closed when DNS resolution cannot be completed
      throw new SsrfBlockedError(`Unable to resolve hostname ${hostname}; failing closed`);
    }

    if (!records || records.length === 0) {
      throw new SsrfBlockedError(`No DNS records found for ${hostname}`);
    }

    for (const rec of records) {
      if (!isAllowlisted && isPrivateOrReservedIp(rec.address)) {
        throw new SsrfBlockedError(
          `Hostname ${hostname} resolved to blocked private/reserved IP ${rec.address}`,
        );
      }
      resolvedAddresses.push(rec.address);
    }
  }

  return {
    normalizedUrl: parsed.toString(),
    hostname,
    port,
    protocol: parsed.protocol,
    isDemoTarget: false,
    resolvedAddresses,
  };
}
