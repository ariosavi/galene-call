export type CallLocationState = {
  autoCall?: boolean
  nonce?: number
}

let nonceSeq = 0

export function autoCallState(): CallLocationState {
  nonceSeq += 1
  return { autoCall: true, nonce: Date.now() + nonceSeq }
}

export function readAutoCall(state: unknown): { auto: boolean, nonce: number | null } {
  if (!state || typeof state !== 'object') return { auto: false, nonce: null }
  const value = state as CallLocationState
  return {
    auto: value.autoCall === true,
    nonce: typeof value.nonce === 'number' ? value.nonce : null,
  }
}

const claimedAutoCalls = new Set<string>()

/** Returns true the first time this navigation should start a call. */
export function claimAutoCall(code: string, nonce: number): boolean {
  const key = `${code}:${nonce}`
  if (claimedAutoCalls.has(key)) return false
  claimedAutoCalls.add(key)
  return true
}
