import { isPublicAddress } from './PublicAddresses';

/** The rule every fetch of an address a person gave is held to (ADR 157): each range refused, in each spelling it may take. */
describe('isPublicAddress', () => {
  it('takes the addresses of the public Internet, in IPv4 and IPv6', () => {
    for (const address of [
      '93.184.216.34',
      '8.8.8.8',
      '1.1.1.1',
      '192.88.98.1',
      '192.89.99.1',
      '2606:2800:220:1:248:1893:25c8:1946',
      '2a00:1450:4007:80c::200e',
      '2001:4860:4860::8888',
      '::ffff:93.184.216.34',
      '::ffff:5db8:d822',
    ]) {
      expect([address, isPublicAddress(address)]).toEqual([address, true]);
    }
  });

  it.each([
    ['this network', '0.0.0.0'],
    ['this network', '0.1.2.3'],
    ['private 10/8', '10.1.2.3'],
    ['carrier-grade NAT', '100.64.0.1'],
    ['carrier-grade NAT', '100.127.255.255'],
    ['loopback', '127.0.0.1'],
    ['loopback', '127.255.0.1'],
    ['the cloud metadata address', '169.254.169.254'],
    ['private 172.16/12', '172.16.0.1'],
    ['private 172.16/12', '172.31.255.255'],
    ['IETF assignments', '192.0.0.8'],
    ['documentation', '192.0.2.1'],
    ['the 6to4 relay anycast', '192.88.99.1'],
    ['private 192.168/16', '192.168.0.1'],
    ['benchmarking', '198.18.0.1'],
    ['benchmarking', '198.19.255.1'],
    ['documentation', '198.51.100.7'],
    ['documentation', '203.0.113.7'],
    ['multicast', '224.0.0.1'],
    ['reserved', '240.0.0.1'],
    ['broadcast', '255.255.255.255'],
  ])('refuses IPv4 %s: %s', (_range, address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    ['unspecified', '::'],
    ['loopback', '::1'],
    ['loopback, written whole', '0:0:0:0:0:0:0:1'],
    ['IPv4-compatible', '::10.0.0.1'],
    ['IPv4-compatible, of a public address too', '::93.184.216.34'],
    ['IPv4-compatible, in hex', '::7f00:1'],
    ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4-mapped private, in hex', '::ffff:a00:1'],
    ['IPv4-mapped metadata, written whole', '0:0:0:0:0:ffff:a9fe:a9fe'],
    ['IPv4-mapped, uppercase', '::FFFF:192.168.1.1'],
    ['NAT64', '64:ff9b::7f00:1'],
    ['NAT64 of a dotted address', '64:ff9b::10.0.0.1'],
    ['NAT64 of a public address too', '64:ff9b::5db8:d822'],
    ['local-use NAT64', '64:ff9b:1::a00:1'],
    ['discard', '100::1'],
    ['Teredo', '2001::1'],
    ['Teredo, written whole', '2001:0:4136:e378:8000:63bf:3fff:fdd2'],
    ['documentation', '2001:db8::1'],
    ['6to4', '2002:7f00:1::1'],
    ['6to4 of a public address too', '2002:5db8:d822::1'],
    ['unique local', 'fc00::1'],
    ['unique local', 'fd12:3456::1'],
    ['link-local', 'fe80::1'],
    ['link-local with a zone', 'fe80::1%eth0'],
    ['site-local', 'fec0::1'],
    ['multicast', 'ff02::1'],
  ])('refuses IPv6 %s: %s', (_range, address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it('refuses what is not an address', () => {
    for (const text of ['', 'not-an-ip', 'example.com', '10.0.0', '1.2.3.4.5', '::g', '1:2:3:4:5:6:7:8:9']) {
      expect([text, isPublicAddress(text)]).toEqual([text, false]);
    }
  });
});
