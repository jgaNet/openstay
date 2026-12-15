import { isIP } from 'node:net';

/**
 * Whether an IP address is one of the public Internet (ADR 157), the rule every fetch of an address a person gave is held to.
 *
 * Refused in IPv4: this network (0/8), private (10/8, 172.16/12, 192.168/16), carrier-grade NAT (100.64/10), loopback (127/8),
 * link-local and the cloud metadata address (169.254/16), the IETF and documentation ranges (192.0/16, 198.51.100/24, 203.0.113/24),
 * the 6to4 relay anycast (192.88.99/24), benchmarking (198.18/15), multicast, reserved and broadcast (224/3).
 *
 * Refused in IPv6: unspecified and loopback, and every IPv4-compatible address (::/96); an IPv4-mapped address (::ffff:0:0/96) is
 * judged as the IPv4 it maps, in any spelling; NAT64 (64:ff9b::/96 and 64:ff9b:1::/48), discard (100::/64), Teredo (2001::/32),
 * documentation (2001:db8::/32) and 6to4 (2002::/16) — each carries, or reaches, an IPv4 address the rule would not see; unique
 * local (fc00::/7), link-local (fe80::/10), site-local (fec0::/10) and multicast (ff00::/8). Anything that is not an address is
 * refused too.
 */
export function isPublicAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return isPublicV4(address);
  if (kind === 6) return isPublicV6(address);
  return false;
}

function isPublicV4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return false; // this network, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
  if (a === 169 && b === 254) return false; // link-local, and the cloud metadata address
  if (a === 172 && b >= 16 && b <= 31) return false; // private
  if (a === 192 && b === 168) return false; // private
  if (a === 192 && b === 0) return false; // IETF assignments, 192.0.0.0/24 and 192.0.2.0/24
  if (a === 192 && b === 88 && c === 99) return false; // the 6to4 relay anycast
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // documentation
  if (a === 203 && b === 0 && c === 113) return false; // documentation
  if (a >= 224) return false; // multicast, reserved and broadcast
  return true;
}

function isPublicV6(address: string): boolean {
  const expanded = expandV6(address.toLowerCase());
  if (expanded === null) return false;
  // IPv4-mapped, ::ffff:a.b.c.d in any spelling: judged as the IPv4 it maps.
  if (expanded.startsWith('00000000000000000000ffff')) return isPublicV4(v4Of(expanded.slice(24)));
  if (expanded.startsWith('000000000000000000000000')) return false; // unspecified, loopback, IPv4-compatible (::/96)
  if (expanded.startsWith('0064ff9b0000000000000000')) return false; // NAT64, 64:ff9b::/96
  if (expanded.startsWith('0064ff9b0001')) return false; // local-use NAT64, 64:ff9b:1::/48
  if (expanded.startsWith('0100000000000000')) return false; // discard, 100::/64
  if (expanded.startsWith('20010000')) return false; // Teredo, 2001::/32
  if (expanded.startsWith('20010db8')) return false; // documentation, 2001:db8::/32
  if (expanded.startsWith('2002')) return false; // 6to4, 2002::/16
  const first = parseInt(expanded.slice(0, 4), 16);
  if ((first & 0xfe00) === 0xfc00) return false; // unique local, fc00::/7
  if ((first & 0xffc0) === 0xfe80) return false; // link-local, fe80::/10
  if ((first & 0xffc0) === 0xfec0) return false; // site-local, fec0::/10
  if ((first & 0xff00) === 0xff00) return false; // multicast, ff00::/8
  return true;
}

/** The dotted IPv4 address the last 8 hex digits of an IPv6 address hold. */
function v4Of(hex: string): string {
  return [0, 2, 4, 6].map(i => parseInt(hex.slice(i, i + 2), 16)).join('.');
}

/** The 32 hex digits of an IPv6 address, a dotted IPv4 tail included, or null when it cannot be read. */
function expandV6(address: string): string | null {
  let text = address;
  const tail = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (tail) {
    const octets = tail.slice(1).map(Number);
    if (octets.some(octet => octet > 255)) return null;
    const hex = octets.map(octet => octet.toString(16).padStart(2, '0')).join('');
    text = `${text.slice(0, tail.index)}${hex.slice(0, 4)}:${hex.slice(4)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (missing > 0 && halves.length !== 2)) return null;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map(group => group.padStart(4, '0')).join('');
}
