import { useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import { getZcashChainId } from '@/core/chains/registry'
import { useTranslation } from '@/i18n'
import { formatSortAddress } from '@/lib/format'
import { DEFAULT_NETWORK } from '@/lib/runtime-network'
import { cn } from '@/lib/utils'
import { submitApprovalWindow } from '@/popup/services/approval-submit'
import { formatChainTransactionExplorerUrl } from '@/popup/services/chain-explorer'
import type { DAppSite } from '@/popup/services/dapp-site'
import {
  parseEvmZcashPayment,
  watchZcashPayment,
  type EvmZcashPaymentView,
  type ZcashPaymentSource,
  type ZcashPaymentStatus
} from '@/popup/services/evm-zcash-payment'
import { finishExtensionPrompt } from '@/popup/services/extension-prompt-surface'
import type { TransactionProgressStep } from '@/popup/services/transaction-progress'
import { AmountDisplay } from '../common/AmountDisplay'
import { InlineError } from '../common/InlineError'
import { TokenIcon } from '../tokens/TokenIcon'
import { TransactionProgressSteps } from '../transaction/TransactionProgressSteps'
import { TransactionReferenceValue } from '../transaction/TransactionReferenceValue'
import { Button } from '../ui/button'
import { ApprovalWindowLayout } from './ApprovalWindowLayout'
import {
  ApprovalDetailCard,
  DAppNetworkCard,
  DAppRequestHeader
} from './ApprovalRequestPresentation'

interface EvmZcashPaymentApprovalProps {
  readonly data: unknown
  readonly requestId: string | null
  readonly site: DAppSite
  readonly isLoading: boolean
  readonly updateError: string
  readonly onSourceChange: (shielded: boolean) => Promise<void>
  readonly onDecision: (approved: boolean) => void
}

type RouteState = 'review' | 'moving' | 'delivered' | 'stopped'

/** The ZEC that leaves and the exact amount that arrives, joined by the route between them. */
function PaymentRoute({
  payment,
  state
}: {
  readonly payment: EvmZcashPaymentView
  readonly state: RouteState
}) {
  const { t } = useTranslation()
  const zcashChainId = getZcashChainId(DEFAULT_NETWORK)
  return (
    <section
      aria-label={t('dapp.payWithZec')}
      className="rounded-2xl bg-gradient-to-b from-primary/10 to-card/70 px-4 pb-4 pt-5"
    >
      <div className="flex items-center">
        <TokenIcon
          assetId={`${zcashChainId}/slip44:133`}
          symbol="ZEC"
          size={48}
          showChainBadge={false}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 160 24"
          preserveAspectRatio="none"
          className={cn(
            'h-6 min-w-0 flex-1',
            state === 'stopped' ? 'text-warning' : 'text-primary'
          )}
        >
          <line
            x1="12"
            x2="148"
            y1="12"
            y2="12"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            className={state === 'delivered' ? undefined : 'payment-route'}
            data-moving={state === 'moving'}
          />
        </svg>
        <span className="relative">
          <TokenIcon
            assetId={payment.asset.assetId}
            symbol={payment.asset.symbol}
            blockchain={payment.asset.blockchain}
            size={48}
            showChainBadge={state !== 'delivered'}
          />
          {state === 'delivered' && (
            <span className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background">
              <Icon icon="lucide:check" width={13} height={13} aria-hidden="true" />
            </span>
          )}
        </span>
      </div>
      <div className="mt-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-muted">{t('dapp.youPayAtMost')}</p>
          <p className="mt-0.5 text-lg font-semibold leading-6">
            <AmountDisplay value={payment.zec} symbol="ZEC" profile="fee" />
          </p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-xs text-muted">
            {t(payment.purpose === 'funding' ? 'dapp.accountReceives' : 'dapp.siteReceives')}
          </p>
          <p className="mt-0.5 text-lg font-semibold leading-6">
            <AmountDisplay value={payment.amount} symbol={payment.asset.symbol} />
          </p>
        </div>
      </div>
    </section>
  )
}

function SourceSelector({
  payment,
  disabled,
  onChange
}: {
  readonly payment: EvmZcashPaymentView
  readonly disabled: boolean
  readonly onChange: (source: ZcashPaymentSource) => void
}) {
  const { t } = useTranslation()
  return (
    <div role="radiogroup" aria-label={t('dapp.payFrom')} className="grid grid-cols-2 gap-2">
      {(['shielded', 'transparent'] as const).map(source => {
        const selected = payment.source === source
        return (
          <button
            key={source}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => {
              if (!selected) onChange(source)
            }}
            className={cn(
              'wallet-interactive min-w-0 rounded-xl border px-3 py-2.5 text-left',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              selected ? 'border-primary bg-primary/10' : 'border-border bg-card/35'
            )}
          >
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Icon
                icon={source === 'shielded' ? 'lucide:shield-check' : 'lucide:eye'}
                width={14}
                height={14}
                aria-hidden="true"
                className={selected ? 'text-primary' : 'text-muted'}
              />
              {t(source === 'shielded' ? 'dapp.shieldedZec' : 'dapp.transparentZec')}
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              {t('send.balance')} <AmountDisplay value={payment.balances[source]} symbol="ZEC" />
            </span>
          </button>
        )
      })}
    </div>
  )
}

function useElapsed(running: boolean): string {
  const [startedAt] = useState(Date.now)
  const [now, setNow] = useState(startedAt)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [running])
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1_000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function PaymentProgress({
  payment,
  site
}: {
  readonly payment: EvmZcashPaymentView
  readonly site: DAppSite
}) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<ZcashPaymentStatus>({
    phase: 'confirming',
    destinationHash: null
  })
  useEffect(() => watchZcashPayment(payment.progressKey, setStatus), [payment.progressKey])
  const { phase, destinationHash } = status
  const delivered = phase === 'delivered'
  const stopped = phase === 'refunded' || phase === 'failed'
  const elapsed = useElapsed(!delivered && !stopped)

  const reached = delivered ? 3 : phase === 'swapping' ? 2 : 1
  const funding = payment.purpose === 'funding'
  const steps = [
    ['sent', t('dapp.zecSent')],
    ['confirmed', t('dapp.zcashConfirms')],
    ['delivered', t(funding ? 'dapp.accountFunded' : 'dapp.sitePaid')]
  ].map(([id, label], index): TransactionProgressStep => {
    const state =
      index < reached ? 'complete' : index > reached ? 'pending' : stopped ? 'failed' : 'active'
    return {
      id,
      label,
      state,
      statusLabel:
        state === 'complete'
          ? t('dapp.stepDone')
          : state === 'active'
            ? t('dapp.stepActive')
            : state === 'failed'
              ? t('dapp.stepStopped')
              : ''
    }
  })
  const reference =
    destinationHash && payment.asset.assetId.includes('/')
      ? new Map([
          [
            'delivered',
            <TransactionReferenceValue
              key={destinationHash}
              hash={destinationHash}
              url={formatChainTransactionExplorerUrl(
                payment.asset.assetId.split('/')[0],
                destinationHash,
                DEFAULT_NETWORK
              )}
              compact
            />
          ]
        ])
      : undefined

  return (
    <ApprovalWindowLayout
      footer={
        <Button
          className="w-full"
          size="lg"
          variant={delivered ? 'default' : 'outline'}
          onClick={finishExtensionPrompt}
        >
          {t(delivered ? 'common.done' : 'common.close')}
        </Button>
      }
    >
      <div className="space-y-5">
        <DAppRequestHeader
          {...site}
          action={t(
            delivered
              ? 'dapp.paymentDelivered'
              : stopped
                ? 'dapp.paymentStopped'
                : 'dapp.paymentOnItsWay'
          )}
        />
        <PaymentRoute
          payment={payment}
          state={delivered ? 'delivered' : stopped ? 'stopped' : 'moving'}
        />
        <TransactionProgressSteps steps={steps} referenceByStepId={reference} />
        {stopped ? (
          <InlineError tone="warning" message={t('dapp.paymentStoppedNote')} />
        ) : (
          !delivered && (
            <p className="flex items-center justify-between gap-3 px-1 text-xs leading-5 text-muted">
              <span>{t('dapp.paymentKeepOpen')}</span>
              <span className="shrink-0 tabular-nums">{elapsed}</span>
            </p>
          )
        )}
      </div>
    </ApprovalWindowLayout>
  )
}

/** A site's payment that the EVM account cannot cover, paid from the user's ZEC instead. */
export function EvmZcashPaymentApproval(props: EvmZcashPaymentApprovalProps) {
  const { t } = useTranslation()
  const payment = parseEvmZcashPayment(props.data)
  const expiresAt = payment?.paidHash ? null : (payment?.expiresAt ?? null)
  const [expired, setExpired] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setExpired(false)
    if (expiresAt === null) return
    const timeout = setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()))
    return () => clearTimeout(timeout)
  }, [expiresAt])

  if (payment && sent) return <PaymentProgress payment={payment} site={props.site} />

  const paid = payment?.paidHash ?? null
  const short = payment !== null && paid === null && payment.quoteId === null
  const busy = props.isLoading || sending
  const pay = async () => {
    if (!props.requestId || !payment || busy) return
    if (paid) return props.onDecision(true)
    setSending(true)
    setError('')
    try {
      await submitApprovalWindow(props.requestId, payment.quoteId)
      setSent(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('dapp.payWithZecExpired'))
      setSending(false)
    }
  }
  const startNewPurchase = async () => {
    if (!props.requestId || busy) return
    setSending(true)
    try {
      await submitApprovalWindow(props.requestId, null)
      finishExtensionPrompt()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('dapp.payWithZecExpired'))
      setSending(false)
    }
  }
  const problem =
    payment === null || expired ? t('dapp.payWithZecExpired') : error || props.updateError

  return (
    <ApprovalWindowLayout
      footer={
        <div className="flex gap-3">
          <Button
            variant="outline"
            className="flex-1"
            size="lg"
            disabled={busy}
            onClick={() => (paid ? void startNewPurchase() : props.onDecision(false))}
          >
            {t(paid ? 'dapp.newPurchase' : 'dapp.reject')}
          </Button>
          <Button
            className="flex-1"
            size="lg"
            isLoading={busy}
            disabled={busy || !payment || expired || short}
            onClick={() => void pay()}
          >
            {t(paid ? 'dapp.usePayment' : 'dapp.payWithZec')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <DAppRequestHeader
          {...props.site}
          action={t(paid ? 'dapp.alreadyPaid' : 'dapp.payWithZec')}
          description={paid ? t('dapp.alreadyPaidNote') : undefined}
        />
        {payment && (
          <>
            <PaymentRoute
              payment={payment}
              state={paid ? 'delivered' : sending ? 'moving' : 'review'}
            />
            {!paid && (
              <SourceSelector
                payment={payment}
                disabled={busy}
                onChange={source => {
                  setError('')
                  void props.onSourceChange(source === 'shielded')
                }}
              />
            )}
            <ApprovalDetailCard ariaLabel={t('send.recipient')} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted">{t('send.recipient')}</span>
                <span className="font-mono text-sm text-foreground/90" title={payment.recipient}>
                  {formatSortAddress(payment.recipient)}
                </span>
              </div>
              {payment.fee !== null && !paid && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-muted">{t('send.networkFee')}</span>
                  <span className="text-sm text-foreground/90">
                    <AmountDisplay value={payment.fee} symbol="ZEC" profile="fee" />
                  </span>
                </div>
              )}
            </ApprovalDetailCard>
            {payment.purpose === 'funding' && (
              <DAppNetworkCard chain={payment.iconChain} network={payment.chainName} />
            )}
            {short ? (
              <InlineError
                tone="warning"
                message={t('dapp.notEnoughZec', { amount: payment.zec })}
              />
            ) : (
              !paid &&
              !problem && (
                <p className="px-1 text-xs leading-5 text-muted">
                  {t(
                    payment.source === 'transparent'
                      ? 'dapp.transparentPaymentNote'
                      : payment.purpose === 'funding'
                        ? 'dapp.fundingNote'
                        : 'dapp.payWithZecNote'
                  )}
                </p>
              )
            )}
          </>
        )}
        {problem && <InlineError message={problem} />}
      </div>
    </ApprovalWindowLayout>
  )
}
