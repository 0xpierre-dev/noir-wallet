import { test } from 'node:test'
import { expect } from '@playwright/test'

import { parseTrustedExtensionRuntimeMessage } from '../../../src/lib/runtime-message-security.ts'
import { needsSiteFunds } from '../../../src/popup/services/site-zec-funding.ts'

test('offers ZEC only on a network where the account has nothing to pay with', () => {
  const chainId = 'eip155:56'
  const needs = (totalRaw, { status = 'ready', chain = chainId, network = 'mainnet' } = {}) =>
    needsSiteFunds(
      {
        chains: [
          {
            chain: { id: chainId },
            status,
            assets: [{ asset: { id: `${chainId}/slip44:714` }, balance: { totalRaw } }]
          }
        ]
      },
      network,
      chain
    )
  expect(needs('0')).toBe(true)
  expect(needs('5000000000000000')).toBe(false)
  // An unread balance is not an empty one.
  expect(needs('0', { status: 'error' })).toBe(false)
  expect(needs('0', { chain: 'eip155:1' })).toBe(false)
  expect(needs('0', { network: 'testnet' })).toBe(false)
})

test('a top-up request carries only an amount the wallet offers', () => {
  const message = {
    type: 'ADD_SITE_FUNDS_WITH_ZEC',
    origin: 'https://shop.example',
    chainId: 'eip155:56',
    usd: 20
  }
  expect(parseTrustedExtensionRuntimeMessage(message)).toEqual(message)
  for (const change of [
    { usd: 5000 },
    { usd: '20' },
    { chainId: 'bip122:0' },
    { recipient: '0x1' }
  ]) {
    expect(() => parseTrustedExtensionRuntimeMessage({ ...message, ...change })).toThrow()
  }
})
