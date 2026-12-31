const REQUEST_TIMEOUT_MS = 5 * 60_000
// A payment settled on another chain can take its review and half an hour more.
const TRANSACTION_TIMEOUT_MS = 45 * 60_000

/** How long a page waits for the wallet's answer. */
export function getDappRequestTimeoutMs(method: string): number {
  return method === 'eth_sendTransaction' ? TRANSACTION_TIMEOUT_MS : REQUEST_TIMEOUT_MS
}
