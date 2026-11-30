/**
 * Usage settings section: the caller tenant's plan, trial consumption and
 * period usage.
 *
 * This is product information for every creator, not provider configuration:
 * the section is registered for everyone, while the Models section that owns
 * provider credentials stays behind the platform-operator gate.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { en } from './locales.ts'
import styles from './UsageSection.module.css'

/** Plan facts the section renders, as `getTenantMetrics` reports them. */
export interface UsagePlan {
  readonly name: string
  readonly slug: string
  readonly token_limit_input: number | null
  readonly token_limit_output: number | null
}

/** Trial and period counters the section renders. */
export interface UsageMetrics {
  readonly tenantId: string
  readonly subscriptionStatus: string
  readonly plan: UsagePlan | null
  readonly isUnlimited?: boolean
  readonly trial: {
    readonly trialEndsAt: string | null
    readonly trialUsed: boolean
    readonly trialTokensUsed: number
    readonly maxTrialTokens: number
    readonly isExpired: boolean
    readonly daysLeft: number
  }
  readonly usage: {
    readonly currentPeriodTokensUsed: number
    readonly totalTokensLimit: number
  }
}

/** Injected dependencies of {@link UsageSection} (slot `inject`). */
export interface UsageSectionInjected {
  /** Read the caller tenant's metrics through the settings Remote. */
  load: () => Promise<UsageMetrics>
  /** Section copy. */
  t: (key: keyof typeof en) => string
}

/** Section owner props plus this section's injected face. */
export type UsageSectionProps = PropsRuntime<'settings.section'> & InjectFace<UsageSectionInjected>

/** Format a token count the way the billing page does. */
function tokens(value: number): string {
  return value.toLocaleString('en-US')
}

/**
 * Localized label for the tenant's subscription state.
 * @param status - `subscription_status` reported for the tenant.
 * @returns copy naming the state, or the stored status for one this build does not know.
 */
function statusLabel(status: string, t: UsageSectionInjected['t']): string {
  switch (status) {
    case 'active': return t('usageStatusActive')
    case 'trial':
    case 'trialing': return t('usageStatusTrial')
    case 'trial_expired': return t('usageStatusTrialExpired')
    case 'past_due': return t('usageStatusPastDue')
    case 'canceled': return t('usageStatusCanceled')
    case 'inactive': return t('usageStatusInactive')
    default: return status
  }
}

/**
 * Render the plan, trial and period usage of the signed-in tenant.
 * @param props - section owner state and the metrics loader.
 * @returns the usage panel.
 */
export function UsageSection(props: UsageSectionProps): ReactNode {
  const { load, t } = props
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error'
    metrics?: UsageMetrics
    message?: string | undefined
  }>({ status: 'loading' })

  // The slot rebuilds the inject face on every render; keep the first loader so
  // the effect below runs once instead of refetching on each parent render.
  const loadRef = useRef(load)
  loadRef.current = load

  const fetchMetrics = useCallback((): void => {
    setState({ status: 'loading' })
    void loadRef.current()
      .then((metrics) => { setState({ status: 'ready', metrics }) })
      // The Remote failure names the cause (expired session, missing row, RPC
      // failure); show it instead of a generic "unavailable" line.
      .catch((error: unknown) => {
        setState({
          status: 'error',
          message: error instanceof Error && error.message !== '' ? error.message : undefined,
        })
      })
  }, [])

  useEffect(() => {
    fetchMetrics()
  }, [fetchMetrics])

  if (state.status === 'loading') {
    return <div className={styles.page} role="status" aria-live="polite">{t('usageLoading')}</div>
  }
  if (state.status === 'error' || state.metrics === undefined) {
    return (
      <div className={styles.page} role="alert">
        <h2 className={styles.title}>{t('usageTitle')}</h2>
        <p className={styles.error}>{t('usageError')}</p>
        {state.message !== undefined && <p className={styles.errorDetail}>{state.message}</p>}
        <button type="button" className={styles.retry} onClick={fetchMetrics}>
          {t('usageRetry')}
        </button>
      </div>
    )
  }

  const { metrics } = state
  const isUnlimitedTenant = metrics.isUnlimited || metrics.plan?.slug === 'enterprise' || metrics.plan?.name === 'Empresarial'
  const isUnlimitedTokens = isUnlimitedTenant || metrics.usage.totalTokensLimit <= 0
  const isUnlimitedTime = isUnlimitedTenant
  const trialLimit = metrics.trial.maxTrialTokens
  const trialPercent = trialLimit > 0
    ? Math.min(100, Math.round((metrics.trial.trialTokensUsed / trialLimit) * 100))
    : 0
  const periodPercent = (!isUnlimitedTokens && metrics.usage.totalTokensLimit > 0)
    ? Math.min(100, Math.round((metrics.usage.currentPeriodTokensUsed / metrics.usage.totalTokensLimit) * 100))
    : 0

  return (
    <div className={styles.page}>
      <h2 className={styles.title}>{t('usageTitle')}</h2>

      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{t('usagePlan')}</dt>
          <dd>{metrics.plan === null ? t('usageNoPlan') : metrics.plan.name}</dd>
        </div>
        <div className={styles.fact}>
          <dt>{t('usageStatus')}</dt>
          <dd>{statusLabel(metrics.subscriptionStatus, t)}</dd>
        </div>
        <div className={styles.fact}>
          <dt>{t('usageTrialEnds')}</dt>
          <dd>
            {isUnlimitedTime
              ? t('usageUnlimited')
              : metrics.trial.isExpired
                ? t('usageTrialExpired')
                : t('usageDaysRemaining').replace('{days}', String(metrics.trial.daysLeft))}
          </dd>
        </div>
      </dl>

      <section className={styles.meter}>
        <div className={styles.meterHead}>
          <span className={styles.meterLabel}>{t('usageTrialTokens')}</span>
          <span className={styles.meterValue}>
            {isUnlimitedTokens || trialLimit <= 0
              ? t('usageTokensUnlimited').replace('{used}', tokens(metrics.trial.trialTokensUsed))
              : t('usageTokensUsed')
                  .replace('{used}', tokens(metrics.trial.trialTokensUsed))
                  .replace('{limit}', tokens(trialLimit))
                  .replace('{percent}', String(trialPercent))}
          </span>
        </div>
        <div
          className={styles.track}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={isUnlimitedTokens || trialLimit <= 0 ? 0 : trialPercent}
        >
          <div className={styles.fill} style={{ width: `${isUnlimitedTokens || trialLimit <= 0 ? 0 : trialPercent}%` }} />
        </div>
        <p className={styles.hint}>{t('usageTrialConsumed')}</p>
      </section>

      <section className={styles.meter}>
        <div className={styles.meterHead}>
          <span className={styles.meterLabel}>{t('usagePeriodTokens')}</span>
          <span className={styles.meterValue}>
            {isUnlimitedTokens
              ? t('usageTokensUnlimited').replace('{used}', tokens(metrics.usage.currentPeriodTokensUsed))
              : t('usageTokensUsed')
                  .replace('{used}', tokens(metrics.usage.currentPeriodTokensUsed))
                  .replace('{limit}', tokens(metrics.usage.totalTokensLimit))
                  .replace('{percent}', String(periodPercent))}
          </span>
        </div>
        <div
          className={styles.track}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={isUnlimitedTokens ? 0 : periodPercent}
        >
          <div className={styles.fill} style={{ width: `${isUnlimitedTokens ? 0 : periodPercent}%` }} />
        </div>
      </section>
    </div>
  )
}
