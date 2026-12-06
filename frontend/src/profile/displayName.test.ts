import { describe, expect, it } from 'vitest'
import { normalizeDisplayName } from './displayName'

describe('display name', () => {
  it('trims, collapses spaces, and keeps at most 40 characters', () => {
    expect(normalizeDisplayName('  Ali   Reza  ')).toBe('Ali Reza')
    expect(normalizeDisplayName('   ')).toBe('')
    expect(normalizeDisplayName('é'.repeat(41))).toBe('é'.repeat(40))
  })
})
