export type Presence = 'online' | 'in-call' | 'offline'

const LABEL: Record<Presence, string> = {
  online: 'Online',
  'in-call': 'In call',
  offline: 'Offline',
}

export function presenceLabel(presence: Presence) {
  return LABEL[presence]
}

type Props = {
  presence: Presence
}

export default function PresenceBadge({ presence }: Props) {
  return (
    <span className={`presence presence--${presence}`}>
      <span className="presence__dot" aria-hidden="true" />
      {presenceLabel(presence)}
    </span>
  )
}
