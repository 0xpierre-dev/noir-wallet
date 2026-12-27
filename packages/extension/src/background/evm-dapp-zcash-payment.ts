import type { EvmNetworkConfig } from '@/config/networks'
import { Eip1193ProviderError } from '@/core/dapp/eip1193'
import type { SwapToken } from '@/core/services/intents-api'
import {
  isDeprecatedIntentsToken,
  resolveIntentsEvmAssets,
  resolveIntentsEvmChainId
} from '@/core/services/intents-evm-assets'
import type { TaskFundingAsset } from '@/core/services/task-funding/task-funding-model'
import type { TaskFundingZcashPort, ZcashFundingScope } from './task-funding-loop'

const DEFAULT_SLIPPAGE_BPS = 100
const DEFAULT_POLL_MS = 5_000
const DEFAULT_WAIT_MS = 20 * 60 * 1_000

export interface EvmDAppZcashPaymentInput {
  readonly origin: string
  readonly scope: ZcashFundingScope
  readonly chainId: string
  // null is the chain's native coin.
  readonly tokenContract: string | null
  readonly recipient: string
  readonly amountRaw: string
}

export interface EvmDAppZcashPayment {
  readonly approvalData: Readonly<Record<string, unknown>>
  /** Sends the ZEC, then resolves with the transaction that paid the recipient. */
  readonly execute: () => Promise<string>
}

export interface EvmDAppZcashPaymentPort {
  /** The same payment already on its way, so that a site asking again does not pay twice. */
  readonly pending: (input: EvmDAppZcashPaymentInput) => Promise<string> | null
  /** Quotes the payment, or resolves with null when ZEC cannot deliver this asset. */
  readonly prepare: (input: EvmDAppZcashPaymentInput) => Promise<EvmDAppZcashPayment | null>
}

export interface EvmDAppZcashPaymentDeps {
  readonly zcash: TaskFundingZcashPort
  readonly resolveAsset: (chainId: string, tokenContract: string | null) => TaskFundingAsset | null
  readonly pollMs?: number
  readonly waitMs?: number
}

/** The 1Click asset for a site's token or native coin, or null when 1Click does not deliver it. */
export function resolveZcashPaymentAsset(
  tokens: readonly SwapToken[],
  networks: readonly EvmNetworkConfig[],
  chainId: string,
  tokenContract: string | null
): TaskFundingAsset | null {
  if (tokenContract !== null) {
    const assetId = `${chainId}/erc20:${tokenContract.toLowerCase()}`
    const asset = resolveIntentsEvmAssets(tokens, networks).find(item => item.assetId === assetId)
    return asset
      ? Object.freeze({
          assetId,
          protocolAssetId: asset.protocolAssetId,
          chainName: asset.blockchain,
          symbol: asset.symbol,
          decimals: asset.decimals,
          mint: asset.contractAddress
        })
      : null
  }
  const currency = networks.find(network => network.chainId === chainId)?.nativeCurrency
  if (!currency) return null
  const token = tokens.find(
    item =>
      !item.contractAddress &&
      !isDeprecatedIntentsToken(item) &&
      item.symbol === currency.symbol &&
      item.decimals === currency.decimals &&
      resolveIntentsEvmChainId(item.blockchain, networks) === chainId
  )
  return token
    ? Object.freeze({
        assetId: `${chainId}/slip44:${currency.slip44Reference}`,
        protocolAssetId: token.assetId,
        chainName: token.blockchain,
        symbol: currency.symbol,
        decimals: currency.decimals,
        mint: null
      })
    : null
}

/**
 * Pays a transfer requested by a site from the account's shielded ZEC. 1Click delivers the exact
 * amount to the recipient on the site's chain, so the site needs no Zcash support.
 */
export function createEvmDAppZcashPaymentPort(
  deps: EvmDAppZcashPaymentDeps
): EvmDAppZcashPaymentPort {
  const { zcash, pollMs = DEFAULT_POLL_MS, waitMs = DEFAULT_WAIT_MS } = deps
  const inFlight = new Map<string, Promise<string>>()
  const keyOf = (input: EvmDAppZcashPaymentInput) =>
    JSON.stringify([
      input.origin,
      input.scope.network,
      input.scope.keyDomainId,
      input.scope.accountId,
      input.chainId,
      input.tokenContract?.toLowerCase() ?? null,
      input.recipient.toLowerCase(),
      input.amountRaw
    ])

  const settle = async (scope: ZcashFundingScope, quoteId: string): Promise<string> => {
    const deadline = Date.now() + waitMs
    while (Date.now() < deadline) {
      // A status that cannot be read says nothing about the payment.
      const status = await zcash.status(scope, quoteId).catch(() => null)
      if (status?.state === 'success' && status.destinationHash) return status.destinationHash
      if (status?.state === 'refunded' || status?.state === 'failed') {
        throw new Eip1193ProviderError(
          -32000,
          'The ZEC payment did not go through. Open Activity in Noir Wallet to follow the refund.'
        )
      }
      await new Promise(resolve => setTimeout(resolve, pollMs))
    }
    throw new Eip1193ProviderError(
      -32000,
      'The ZEC payment is still on its way. Open Activity in Noir Wallet before paying again.'
    )
  }

  return {
    pending: input => inFlight.get(keyOf(input)) ?? null,

    async prepare(input) {
      const asset = deps.resolveAsset(input.chainId, input.tokenContract)
      if (!asset) return null
      const { scope } = input
      const quote = await zcash.quote({
        scope,
        recipient: input.recipient,
        exactOutputRaw: input.amountRaw,
        destination: asset,
        slippageBps: DEFAULT_SLIPPAGE_BPS
      })
      return Object.freeze({
        approvalData: Object.freeze({
          recipient: input.recipient,
          amountRaw: input.amountRaw,
          asset: Object.freeze({ symbol: asset.symbol, decimals: asset.decimals }),
          amountZats: quote.amountRaw,
          feeZats: quote.feeRaw,
          expiresAt: quote.expiresAt
        }),
        execute: () => {
          const key = keyOf(input)
          const payment = zcash
            .send(scope, quote.quoteId)
            .then(() => settle(scope, quote.quoteId))
            .finally(() => inFlight.delete(key))
          inFlight.set(key, payment)
          return payment
        }
      })
    }
  }
}
