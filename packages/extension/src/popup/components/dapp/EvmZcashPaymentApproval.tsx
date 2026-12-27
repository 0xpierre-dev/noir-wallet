import { useEffect, useState } from 'react'
import { useTranslation } from '@/i18n'
import { ZEC_DECIMALS } from '@/config/wallet'
import { formatSortAddress } from '@/lib/format'
import { formatBaseUnitDecimalAmount } from '@/lib/number-format'
import type { DAppSite } from '@/popup/services/dapp-site'
import { AmountDisplay } from '../common/AmountDisplay'
import { InlineError } from '../common/InlineError'
import { Button } from '../ui/button'
import { ApprovalWindowLayout } from './ApprovalWindowLayout'
import {
  ApprovalDetailCard,
  DAppNetworkCard,
  DAppRequestHeader
} from './ApprovalRequestPresentation'

interface EvmZcashPaymentApprovalProps {
  readonly data: unknown
  readonly site: DAppSite
  readonly isLoading: boolean
  readonly onDecision: (approved: boolean) => void
}

function parsePayment(value: unknown) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const data = value as Record<string, unknown>
  const asset = data.asset as { symbol?: unknown; decimals?: unknown } | null | undefined
  const isRaw = (raw: unknown): raw is string =>
    typeof raw === 'string' && /^[1-9]\d{0,77}$/.test(raw)
  if (
    !isRaw(data.amountRaw) ||
    !isRaw(data.amountZats) ||
    !isRaw(data.feeZats) ||
    typeof data.recipient !== 'string' ||
    !/^0x[0-9a-fA-F]{40}$/.test(data.recipient) ||
    typeof data.expiresAt !== 'number' ||
    typeof data.chainName !== 'string' ||
    typeof data.iconChain !== 'string' ||
    typeof asset?.symbol !== 'string' ||
    typeof asset.decimals !== 'number'
  ) {
    return null
  }
  return {
    amount: formatBaseUnitDecimalAmount(BigInt(data.amountRaw), asset.decimals),
    symbol: asset.symbol,
    zec: formatBaseUnitDecimalAmount(BigInt(data.amountZats), ZEC_DECIMALS),
    fee: formatBaseUnitDecimalAmount(BigInt(data.feeZats), ZEC_DECIMALS),
    recipient: data.recipient,
    expiresAt: data.expiresAt,
    chainName: data.chainName,
    iconChain: data.iconChain
  }
}

/** A site's payment that the EVM account cannot cover, paid from shielded ZEC instead. */
export function EvmZcashPaymentApproval(props: EvmZcashPaymentApprovalProps) {
  const { t } = useTranslation()
  const payment = parsePayment(props.data)
  const expiresAt = payment?.expiresAt
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    if (expiresAt === undefined) return
    const timeout = setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()))
    return () => clearTimeout(timeout)
  }, [expiresAt])

  return (
    <ApprovalWindowLayout
      footer={
        <div className="flex gap-3">
          <Button
            variant="outline"
            className="flex-1"
            size="lg"
            disabled={props.isLoading}
            onClick={() => props.onDecision(false)}
          >
            {t('dapp.reject')}
          </Button>
          <Button
            className="flex-1"
            size="lg"
            isLoading={props.isLoading}
            disabled={!payment || expired}
            onClick={() => props.onDecision(true)}
          >
            {t('dapp.payWithZec')}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <DAppRequestHeader {...props.site} action={t('dapp.payWithZec')} />
        {payment && (
          <>
            <ApprovalDetailCard ariaLabel={t('dapp.payWithZec')}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted">{t('dapp.siteReceives')}</span>
                <span className="text-xl font-semibold tabular-nums">
                  <AmountDisplay value={payment.amount} symbol={payment.symbol} />
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted">{t('dapp.youPayAtMost')}</span>
                <span className="text-sm text-primary tabular-nums">
                  <AmountDisplay value={payment.zec} symbol="ZEC" profile="fee" />
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted">{t('send.recipient')}</span>
                <span className="font-mono text-sm text-foreground/90" title={payment.recipient}>
                  {formatSortAddress(payment.recipient)}
                </span>
              </div>
            </ApprovalDetailCard>
            <DAppNetworkCard
              chain={payment.iconChain}
              network={payment.chainName}
              fee={
                <span className="text-sm text-foreground/90 tabular-nums">
                  <AmountDisplay value={payment.fee} symbol="ZEC" profile="fee" />
                </span>
              }
            />
            <p className="px-1 text-xs leading-5 text-muted">{t('dapp.payWithZecNote')}</p>
          </>
        )}
        {(!payment || expired) && <InlineError message={t('dapp.payWithZecExpired')} />}
      </div>
    </ApprovalWindowLayout>
  )
}
