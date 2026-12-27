/** The dollar amounts of ZEC offered to top up the account a site uses. */
export const SITE_ZEC_FUNDING_USD = [5, 20, 50] as const

export interface SiteZecFundingRequest {
  readonly origin: string
  readonly chainId: string
  readonly usd: (typeof SITE_ZEC_FUNDING_USD)[number]
}
