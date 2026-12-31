import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface UrlGuardOptions {
  allowPrivate?: boolean;
}

function ipv4ToInt(ip: string): number | null {
  const octets = ip.split(".");
  if (octets.length !== 4) {
    return null;
  }
  let result = 0;
  for (const part of octets) {
    const num = Number.parseInt(part, 10);
    if (!Number.isInteger(num) || num < 0 || num > 255) {
      return null;
    }
    result = (result << 8) + num;
  }
  return result >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  if (value === null) {
    return true;
  }
  const inRange = (cidrBase: string, prefixLen: number): boolean => {
    const base = ipv4ToInt(cidrBase);
    if (base === null) return false;
    const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
    return (value & mask) === (base & mask);
  };
  return (
    inRange("0.0.0.0", 8) ||
    inRange("10.0.0.0", 8) ||
    inRange("100.64.0.0", 10) ||
    inRange("127.0.0.0", 8) ||
    inRange("169.254.0.0", 16) ||
    inRange("172.16.0.0", 12) ||
    inRange("192.0.0.0", 24) ||
    inRange("192.168.0.0", 16) ||
    inRange("198.18.0.0", 15) ||
    inRange("224.0.0.0", 4) ||
    inRange("240.0.0.0", 4)
  );
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") {
    return true;
  }
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice("::ffff:".length);
    if (isIP(mapped) === 4) {
      return isPrivateIpv4(mapped);
    }
  }
  const firstHextet = lower.split(":")[0] ?? "";
  if (firstHextet.startsWith("fc") || firstHextet.startsWith("fd")) {
    return true;
  }
  if (
    firstHextet.startsWith("fe8") ||
    firstHextet.startsWith("fe9") ||
    firstHextet.startsWith("fea") ||
    firstHextet.startsWith("feb")
  ) {
    return true;
  }
  if (firstHextet.startsWith("ff")) {
    return true;
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    return isPrivateIpv4(ip);
  }
  if (version === 6) {
    return isPrivateIpv6(ip);
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata.google.internal"
  );
}

export async function validateExternalBaseUrl(
  rawUrl: string,
  options: UrlGuardOptions = {},
): Promise<string> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid URL format");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded URL credentials are not allowed");
  }
  if (!parsed.hostname) {
    throw new Error("URL hostname is required");
  }

  if (!options.allowPrivate) {
    const rawHost = parsed.hostname.replace(/^\[|\]$/g, "");
    if (isBlockedHostname(rawHost)) {
      throw new Error("Private or internal hostnames are not allowed");
    }

    if (isIP(rawHost) !== 0) {
      if (isBlockedIpAddress(rawHost)) {
        throw new Error("Private, loopback, or reserved IPs are not allowed");
      }
    } else {
      let addresses: Array<{ address: string; family: number }>;
      try {
        addresses = await lookup(rawHost, { all: true, verbatim: true });
      } catch {
        throw new Error(`Unable to resolve hostname: ${rawHost}`);
      }
      if (addresses.length === 0) {
        throw new Error(`Hostname resolved to no addresses: ${rawHost}`);
      }
      for (const entry of addresses) {
        if (isBlockedIpAddress(entry.address)) {
          throw new Error(
            "URL resolves to a private, loopback, or reserved IP address",
          );
        }
      }
    }
  }

  parsed.hash = "";
  parsed.search = "";
  const normalized = parsed.toString().replace(/\/+$/, "");
  return normalized;
}
