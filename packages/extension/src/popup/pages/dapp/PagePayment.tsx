import { useCallback, useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import type { PagePaymentAsset, PagePaymentView } from '@/config/page-zec-payment'
import { useTranslation } from '@/i18n'
import {
  isExtensionPromptOpen,
  returnHomeAfterPrompt
} from '@/popup/services/extension-prompt-surface'
import {
  pagePaymentAmountRaw,
  payPageWithZec,
  readPagePayment
} from '@/popup/services/page-zec-payment'
import { ChainSelector } from '../../components/common/ChainSelector'
import { InlineError } from '../../components/common/InlineError'
import { PageHeader } from '../../components/common/PageHeader'
import { TokenIcon } from '../../components/tokens/TokenIcon'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { useNavigate } from '../../provider/Router'

/** Pays the address and amount a page shows. The user checks them here, then picks the ZEC. */
export function PagePayment() {
  const { t } = useTranslation()
  const { navigate } = useNavigate()
  const [view, setView] = useState<PagePaymentView | null>(null)
  const [loading, setLoading] = useState(true)
  const [recipient, setRecipient] = useState('')
  const [amount, setAmount] = useState('')
  const [asset, setAsset] = useState<PagePaymentAsset | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState('')

  const read = useCallback(async () => {
    setLoading(true)
    setError('')
    const next = await readPagePayment().catch(() => null)
    setView(next)
    setRecipient(next?.found?.recipient ?? '')
    setAmount(next?.found?.amount ?? '')
    setAsset(next?.found?.asset ?? null)
    setLoading(false)
  }, [])
  useEffect(() => void read(), [read])

  const address = recipient.trim()
  const validAddress = /^0x[0-9a-fA-F]{40}$/.test(address)
  const amountRaw = asset && pagePaymentAmountRaw(amount, asset)
  const pay = async () => {
    if (!view || !asset || !amountRaw) return
    setPaying(true)
    setError('')
    try {
      const sent = await payPageWithZec({
        origin: view.origin,
        chainId: asset.chainId,
        tokenContract: asset.tokenContract,
        recipient: address,
        amountRaw
      })
      if (!sent) return
      // In the side panel, the progress of the payment has taken this page's place.
      if (isExtensionPromptOpen()) returnHomeAfterPrompt()
      else navigate('/')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('dapp.payPageFailed'))
    } finally {
      setPaying(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('dapp.payPage')}
        showBack
        onBack={() => navigate('/')}
        action={{
          ariaLabel: t('dapp.payPageRead'),
          icon: (
            <Icon
              icon="lucide:refresh-cw"
              width={18}
              height={18}
              className={loading ? 'animate-spin' : ''}
            />
          ),
          onClick: () => void read()
        }}
      />
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={event => {
          event.preventDefault()
          void pay()
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-3">
          <p role="status" className="rounded-xl bg-card/70 px-4 py-3 text-sm text-muted">
            {loading
              ? t('dapp.payPageReading')
              : view?.found
                ? t('dapp.payPageFound', { site: view.host })
                : t('dapp.payPageNotFound')}
          </p>
          <label className="flex flex-col gap-1.5 text-xs text-muted">
            {t('dapp.payPageAddress')}
            <textarea
              rows={2}
              value={recipient}
              onChange={event => setRecipient(event.target.value)}
              placeholder="0x…"
              spellCheck={false}
              aria-invalid={address !== '' && !validAddress}
              className="wallet-interactive w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm break-all text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive"
            />
            {view?.found && address.toLowerCase() !== view.found.recipient.toLowerCase() && (
              <span role="alert" className="text-warning">
                {t('dapp.payPageOtherAddress')}
              </span>
            )}
          </label>
          <div className="flex flex-col gap-1.5 text-xs text-muted">
            {t('dapp.payPageCurrency')}
            <button
              type="button"
              aria-haspopup="dialog"
              disabled={!view}
              onClick={() => setSelecting(true)}
              className="wallet-interactive flex h-12 items-center gap-3 rounded-md border border-input px-3 text-left text-sm text-foreground hover:border-foreground/25 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
            >
              {asset && (
                <TokenIcon
                  assetId={asset.assetId}
                  symbol={asset.symbol}
                  icon={asset.iconUrl}
                  blockchain={asset.iconChain}
                  size={28}
                />
              )}
              <span className="min-w-0 flex-1 truncate font-medium">
                {asset ? `${asset.symbol} · ${asset.chainName}` : t('dapp.payPageChoose')}
              </span>
              <Icon icon="lucide:chevron-down" width={16} height={16} className="text-muted" />
            </button>
            <span>{t('dapp.payPageNetworkNote')}</span>
          </div>
          <label className="flex flex-col gap-1.5 text-xs text-muted">
            {t('dapp.payPageAmount')}
            <Input
              value={amount}
              onChange={event => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder="0.00"
              endContent={
                asset && <span className="text-sm font-medium text-foreground">{asset.symbol}</span>
              }
              aria-invalid={asset !== null && amount !== '' && !amountRaw}
              className="h-12 text-lg font-semibold tabular-nums text-foreground md:text-lg"
            />
          </label>
          {error && <InlineError message={error} />}
        </div>
        <div className="shrink-0 px-5 py-4">
          <Button
            type="submit"
            className="w-full"
            disabled={loading || paying || !validAddress || !amountRaw}
          >
            {paying ? t('dapp.payPagePreparing') : t('common.continue')}
          </Button>
        </div>
      </form>
      <ChainSelector
        open={selecting}
        onOpenChange={setSelecting}
        title={t('dapp.payPageCurrency')}
        options={(view?.assets ?? []).map(item => ({
          id: item.assetId,
          name: `${item.symbol} · ${item.chainName}`,
          icon: item.iconChain
        }))}
        selectedId={asset?.assetId}
        onSelect={id => {
          setAsset(view?.assets.find(item => item.assetId === id) ?? null)
          setSelecting(false)
        }}
      />
    </div>
  )
}
