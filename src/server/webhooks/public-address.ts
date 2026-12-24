import { BlockList, isIP } from 'node:net'

type Range = readonly [network: string, prefix: number]

/** Every range of IPv4 that is not for hosts on the internet (IANA special-purpose registry). */
const NOT_PUBLIC_IPV4: ReadonlyArray<Range> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]

/** The one range IPv6 hosts on the internet are in; the private, local and translated ranges are outside it. */
const IPV6_HOSTS: Range = ['2000::', 3]

/** What is inside that range and leads elsewhere: tunnels that carry an IPv4 address, documentation and tests. */
const NOT_PUBLIC_IPV6: ReadonlyArray<Range> = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
]

function listOf(
  ranges: ReadonlyArray<Range>,
  type: 'ipv4' | 'ipv6',
): BlockList {
  const list = new BlockList()
  for (const [network, prefix] of ranges) list.addSubnet(network, prefix, type)
  return list
}

const notPublicIpv4 = listOf(NOT_PUBLIC_IPV4, 'ipv4')
const ipv6Hosts = listOf([IPV6_HOSTS], 'ipv6')
const notPublicIpv6 = listOf(NOT_PUBLIC_IPV6, 'ipv6')

/** Whether an IP address is a host on the internet, and not on this machine, in this network or in a cloud's own. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address)
  if (version === 4) return !notPublicIpv4.check(address, 'ipv4')
  if (version !== 6 || address.includes('%')) return false
  return (
    ipv6Hosts.check(address, 'ipv6') && !notPublicIpv6.check(address, 'ipv6')
  )
}
