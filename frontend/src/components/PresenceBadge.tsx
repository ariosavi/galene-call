import type { PeerStatus } from '../contacts/types'

const LABEL: Record<PeerStatus, string> = {
  online: 'Online',
  in_call: 'In call',
  offline: 'Offline',
}

/**
 * Presence for one contact.
 * Pass `peer.status` from GET /api/me/rooms.
 * The server reports in_call for a ringing caller; the callee stays online or offline until they accept.
 * Omit the badge when peer is null (nobody else, or more than one other person).
 */
export default function PresenceBadge({ status }: { status: PeerStatus }) {
  return (
    <span className={`presence presence-${status}`}>
      <span className="presence-dot" aria-hidden="true" />
      {LABEL[status]}
    </span>
  )
}
