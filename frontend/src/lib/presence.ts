export type PresenceStatus = 'online' | 'incall' | 'offline'

export interface PeerPresence {
  deviceId: string
  name: string
  status: PresenceStatus
}

export interface PresenceSummary {
  status: 'unknown' | PresenceStatus
  name: string
}

/** Pick the most relevant other device: in a call, then online, then offline. */
export function summarizePeers(peers: PeerPresence[]): PresenceSummary {
  if (peers.length === 0) return { status: 'unknown', name: '' }
  const rank: Record<PresenceStatus, number> = { incall: 0, online: 1, offline: 2 }
  const sorted = [...peers].sort((a, b) => rank[a.status] - rank[b.status])
  const top = sorted[0]
  return { status: top.status, name: top.name || 'Guest' }
}

export function presenceLabel(summary: PresenceSummary): string {
  const name = summary.name || 'They'
  switch (summary.status) {
    case 'online':
      return `${name} is online`
    case 'incall':
      return `${name} is in a call`
    case 'offline':
      return `${name} is offline`
    default:
      return 'Waiting for them to open this link'
  }
}
