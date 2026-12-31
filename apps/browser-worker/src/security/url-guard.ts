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
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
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

function parseIpv6Groups(ip: string): number[] | null {
  const withoutZone = ip.split("%")[0] ?? "";
  let normalized = withoutZone.toLowerCase();

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) to two 16-bit hextets
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.includes(".")) {
    const tail = normalized.slice(lastColon + 1);
    const v4 = ipv4ToInt(tail);
    if (v4 === null) {
      return null;
    }
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) {
    return null;
  }

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const parts = side.split(":");
    const groups: number[] = [];
    for (const part of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) {
        return null;
      }
      groups.push(Number.parseInt(part, 16));
    }
    return groups;
  };

  if (halves.length === 1) {
    const full = parseSide(halves[0] ?? "");
    return full && full.length === 8 ? full : null;
  }

  const left = parseSide(halves[0] ?? "");
  const right = parseSide(halves[1] ?? "");
  if (!left || !right) {
    return null;
  }
  const missing = 8 - left.length - right.length;
  if (missing < 0) {
    return null;
  }
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isPrivateIpv6(ip: string): boolean {
  const withoutZone = ip.split("%")[0] ?? "";
  const lower = withoutZone.toLowerCase();
  if (lower === "::" || lower === "::1") {
    return true;
  }

  const groups = parseIpv6Groups(lower);
  if (!groups) {
    return true;
  }

  const isAllZeroPrefix =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0;

  // Unspecified (::) and loopback (::1)
  if (isAllZeroPrefix && groups[5] === 0 && groups[6] === 0) {
    if (groups[7] === 0 || groups[7] === 1) {
      return true;
    }
  }

  // IPv4-mapped IPv6 (::ffff:0:0/96)
  if (isAllZeroPrefix && groups[5] === 0xffff) {
    const hi = groups[6] ?? 0;
    const lo = groups[7] ?? 0;
    const mappedIpv4 = `${(hi >>> 8) & 0xff}.${hi & 0xff}.${(lo >>> 8) & 0xff}.${lo & 0xff}`;
    return isPrivateIpv4(mappedIpv4);
  }

  // Also explicitly fail-closed on raw ::ffff: strings
  if (lower.startsWith("::ffff:")) {
    return true;
  }

  const first = groups[0] ?? 0;
  // Unique-local fc00::/7
  if (first >= 0xfc00 && first <= 0xfdff) {
    return true;
  }
  // Link-local fe80::/10
  if (first >= 0xfe80 && first <= 0xfebf) {
    return true;
  }
  // Multicast ff00::/8
  if (first >= 0xff00) {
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

  return parsed.toString();
}
