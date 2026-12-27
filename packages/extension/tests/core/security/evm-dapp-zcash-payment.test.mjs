import { test } from 'node:test'
import { expect } from '@playwright/test'

import {
  createEvmDAppZcashPaymentPort,
  resolveZcashPaymentAsset
} from '../../../src/background/evm-dapp-zcash-payment.ts'
import { BUILTIN_EVM_NETWORKS } from '../../../src/config/networks.ts'

const USDT = '0x55d398326f99059ff775485246999027b3197955'
const HASH = `0x${'ab'.repeat(32)}`
const tokens = [
  {
    assetId: 'nep245:v2_1.omni.hot.tg:56_2CMMyVTGZkeyNZTSvS5sarzfir6g',
    blockchain: 'bsc',
    symbol: 'USDT(DEPRECATED)',
    decimals: 18,
    contractAddress: USDT
  },
  {
    assetId: `nep141:bnb-${USDT}.omdep.near`,
    blockchain: 'bsc',
    symbol: 'USDT',
    decimals: 18,
    contractAddress: USDT
  },
  { assetId: 'nep141:bnb.omdep.near', blockchain: 'bsc', symbol: 'BNB', decimals: 18 }
]
const resolveAsset = (chainId, contract) =>
  resolveZcashPaymentAsset(tokens, BUILTIN_EVM_NETWORKS.mainnet, chainId, contract)
const input = {
  origin: 'https://shop.example',
  scope: { network: 'mainnet', keyDomainId: 'wallet-1', accountId: 'account-1' },
  chainId: 'eip155:56',
  tokenContract: USDT,
  recipient: '0x2222222222222222222222222222222222222222',
  amountRaw: '20000000000000000000'
}

function harness(states) {
  const quotes = []
  const sent = []
  const port = createEvmDAppZcashPaymentPort({
    resolveAsset,
    pollMs: 1,
    waitMs: 200,
    zcash: {
      async quote(request) {
        quotes.push(request)
        return {
          quoteId: `quote-${quotes.length}`,
          amountRaw: '2509992',
          expectedOutputRaw: request.exactOutputRaw,
          minimumOutputRaw: request.exactOutputRaw,
          expiresAt: Date.now() + 60_000,
          feeRaw: '15000'
        }
      },
      async send(_scope, quoteId) {
        sent.push(quoteId)
      },
      async status() {
        const next = states.length > 1 ? states.shift() : states[0]
        if (next instanceof Error) throw next
        return next
      }
    }
  })
  return { port, quotes, sent }
}

test.describe('Site payments from shielded ZEC', () => {
  test('pays the live asset, never a retired duplicate of the same contract', () => {
    expect(resolveAsset('eip155:56', USDT.toUpperCase().replace('0X', '0x'))).toMatchObject({
      assetId: `eip155:56/erc20:${USDT}`,
      protocolAssetId: `nep141:bnb-${USDT}.omdep.near`
    })
    expect(resolveAsset('eip155:56', null)).toMatchObject({
      assetId: 'eip155:56/slip44:714',
      protocolAssetId: 'nep141:bnb.omdep.near'
    })
    expect(resolveAsset('eip155:1', null)).toBeNull()
    expect(resolveAsset('eip155:56', input.recipient)).toBeNull()
  })

  test('answers the site once the exact amount has reached the recipient', async () => {
    const { port, quotes, sent } = harness([
      { state: 'pending' },
      new Error('offline'),
      { state: 'success' },
      { state: 'success', destinationHash: HASH }
    ])
    const payment = await port.prepare(input)
    expect(quotes[0]).toMatchObject({
      recipient: input.recipient,
      exactOutputRaw: input.amountRaw,
      destination: { symbol: 'USDT' }
    })
    expect(sent).toEqual([])
    expect(await payment.execute()).toBe(HASH)
    expect(sent).toEqual(['quote-1'])
    expect(port.pending(input)).toBeNull()
  })

  test('joins a payment already on its way instead of paying again', async () => {
    const { port } = harness([{ state: 'pending' }, { state: 'success', destinationHash: HASH }])
    const payment = await port.prepare(input)
    const running = payment.execute()
    expect(port.pending({ ...input, amountRaw: '1' })).toBeNull()
    expect(port.pending({ ...input, origin: 'https://other.example' })).toBeNull()
    expect(await port.pending(input)).toBe(HASH)
    await running
  })

  test('tells the site when the ZEC is refunded or still on its way', async () => {
    const refunded = await harness([{ state: 'refunded' }]).port.prepare(input)
    await expect(refunded.execute()).rejects.toMatchObject({ code: -32000 })
    const slow = await harness([{ state: 'pending' }]).port.prepare(input)
    await expect(slow.execute()).rejects.toThrow('still on its way')
  })
})
