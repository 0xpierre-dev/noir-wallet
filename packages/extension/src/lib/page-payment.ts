const ADDRESS = /(?<![0-9a-zA-Z])0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/g
const AMOUNT =
  /(?<![\w.,])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|\d[\d.,]*)\s*(USDT|USDC|BNB|ETH)\b(?!\s*[=≈])/gi
const MAX_AMOUNT_DISTANCE = 600

const NETWORKS: readonly (readonly [string, RegExp])[] = [
  ['eip155:56', /\b(?:BNB (?:Smart )?Chain|Binance Smart Chain|BSC|BEP-?20)\b/i],
  ['eip155:1', /\b(?:Ethereum|ERC-?20)\b/i],
  ['eip155:8453', /\bBase\b/],
  ['eip155:42161', /\bArbitrum\b/i],
  ['eip155:137', /\bPolygon\b/i],
  ['eip155:10', /\b(?:Optimism|OP Mainnet)\b/i]
]
// Named beside another network, these leave the choice to the user.
const OTHER_NETWORKS =
  /\b(?:Avalanche|Gnosis|Linea|Scroll|zkSync|Mantle|Celo|Fantom|Sonic|Monad|Berachain|Plasma|HyperEVM|X Layer|opBNB|Tron|TRC-?20|Solana)\b/i

export interface PagePaymentCandidate {
  readonly recipient: string
  // Null when the amounts around the address differ.
  readonly amount: string | null
  // Null when no amount is written near the address.
  readonly symbol: string | null
}

export interface PagePaymentRead {
  readonly candidates: readonly PagePaymentCandidate[]
  // Only when the page names a single network: money sent on another one is lost.
  readonly chainId: string | null
}

/** Reads an amount as people write it, or null when its separators could mean two things. */
export function parsePageAmount(value: string, symbol = ''): string | null {
  // "2 500" may be one number or two.
  const text = value.trim().replace(/[\u00a0\u202f]/g, '')
  const comma = text.lastIndexOf(',')
  const dot = text.lastIndexOf('.')
  let decimal = text
  if (comma >= 0 && dot >= 0) {
    const [thousands, point] = comma > dot ? ['.', ','] : [',', '.']
    decimal = text.split(thousands).join('').replace(point, '.')
  } else if (/^USD[TC]$/i.test(symbol) && /^[1-9]\d{0,2}\.\d{3}$/.test(text)) {
    // "1.500 USDT" is one and a half, or fifteen hundred.
    return null
  } else if (comma >= 0) {
    if (/^\d{1,3}(?:,\d{3})+$/.test(text)) return null
    decimal = text.replace(',', '.')
  }
  return /^\d+(?:\.\d+)?$/.test(decimal) && Number(decimal) > 0 ? decimal : null
}

/** The payments a page shows as text: an address, and the amount written near it. */
export function readPagePayments(text: string): PagePaymentRead {
  const amounts = [...text.matchAll(AMOUNT)].map(match => ({
    amount: parsePageAmount(match[1], match[2]),
    symbol: match[2].toUpperCase(),
    index: match.index
  }))
  const candidates = new Map<string, PagePaymentCandidate>()
  for (const match of text.matchAll(ADDRESS)) {
    const key = match[0].toLowerCase()
    if (candidates.has(key)) continue
    const near = amounts.filter(item => Math.abs(item.index - match.index) <= MAX_AMOUNT_DISTANCE)
    const agree = near.every(
      ({ amount, symbol }) => amount === near[0].amount && symbol === near[0].symbol
    )
    candidates.set(key, {
      recipient: match[0],
      amount: agree ? (near[0]?.amount ?? null) : null,
      symbol: near[0]?.symbol ?? null
    })
  }
  const networks = NETWORKS.filter(([, name]) => name.test(text))
  return {
    candidates: [...candidates.values()],
    chainId: networks.length === 1 && !OTHER_NETWORKS.test(text) ? networks[0][0] : null
  }
}
