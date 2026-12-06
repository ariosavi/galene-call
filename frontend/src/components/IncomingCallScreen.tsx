import Avatar from './Avatar'
import PresenceBadge, { type Presence } from './PresenceBadge'
import { IconPhone } from './icons'

type Props = {
  callerName: string
  presence: Presence
  onAccept: () => void
  onDecline: () => void
}

export default function IncomingCallScreen({ callerName, presence, onAccept, onDecline }: Props) {
  return (
    <div className="screen">
      <main className="screen__main">
        <div className="identity">
          <div className="halo halo--incoming">
            <span className="halo__ring" />
            <span className="halo__ring halo__ring--delay" />
            <Avatar name={callerName} size="lg" />
          </div>
          <p className="eyebrow eyebrow--incoming" role="status">
            Incoming call
          </p>
          <h1 className="identity__name">{callerName}</h1>
          <PresenceBadge presence={presence} />
        </div>
      </main>
      <div className="screen__actions">
        <div className="call-actions">
          <button type="button" className="call-action" data-action="decline" onClick={onDecline}>
            <span className="call-action__btn call-action__btn--decline">
              <span className="icon-end">
                <IconPhone size={28} />
              </span>
            </span>
            <span className="call-action__label">Decline</span>
          </button>
          <button type="button" className="call-action" data-action="accept" onClick={onAccept}>
            <span className="call-action__btn call-action__btn--accept">
              <IconPhone size={28} />
            </span>
            <span className="call-action__label">Accept</span>
          </button>
        </div>
      </div>
    </div>
  )
}
