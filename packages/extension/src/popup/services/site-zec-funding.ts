import { BUILTIN_EVM_NETWORKS } from '@/config/networks'
import type { SiteZecFundingRequest } from '@/config/site-zec-funding'
import type { PortfolioReadModel } from '@/core/portfolio'
import type { Network } from '@/types/wallet'

// 0.0001 of the network's coin hardly pays for a transaction.
const DUST_RAW = 10n ** 14n

/**
 * Whether the account has next to nothing to pay with on a site's network. Many sites check that
 * themselves and never ask the wallet, so it cannot offer ZEC at the time of the payment.
 */
export function needsSiteFunds(
  portfolio: PortfolioReadModel | null,
  network: Network,
  chainId: string
): boolean {
  const config = BUILTIN_EVM_NETWORKS[network].find(item => item.chainId === chainId)
  const chain = portfolio?.chains.find(item => item.chain.id === chainId)
  if (network !== 'mainnet' || !config || chain?.status !== 'ready') return false
  const nativeAssetId = `${chainId}/slip44:${config.nativeCurrency.slip44Reference}`
  return !chain.assets.some(
    ({ asset, balance }) => asset.id === nativeAssetId && BigInt(balance.totalRaw) > DUST_RAW
  )
}

export async function addSiteFundsWithZec(request: SiteZecFundingRequest): Promise<void> {
  const response = await chrome.runtime.sendMessage({ type: 'ADD_SITE_FUNDS_WITH_ZEC', ...request })
  if (response?.success !== true) throw new Error(response?.error || 'ZEC could not be added')
}
