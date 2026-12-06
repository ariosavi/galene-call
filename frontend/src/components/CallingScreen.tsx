import Avatar from './Avatar'
import PresenceBadge, { type Presence } from './PresenceBadge'

type Props = {
  calleeName: string
  presence: Presence
  onCancel: () => void
}

export default function CallingScreen({ calleeName, presence, onCancel }: Props) {
  return (
    <div className="screen">
      <main className="screen__main">
        <div className="identity">
          <div className="halo halo--calling">
            <span className="halo__ring" />
            <span className="halo__ring halo__ring--delay" />
            <Avatar name={calleeName} size="lg" />
          </div>
          <p className="eyebrow eyebrow--calling" role="status">
            Calling…
          </p>
          <h1 className="identity__name">{calleeName}</h1>
          <PresenceBadge presence={presence} />
        </div>
      </main>
      <div className="screen__actions">
        <button type="button" className="btn btn--danger" data-action="cancel" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
