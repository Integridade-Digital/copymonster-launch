// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { UsageSection } from '../src/client/UsageSection.tsx'
import type { UsageMetrics, UsageSectionProps } from '../src/client/UsageSection.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en): string => en[key]

describe('UsageSection', () => {
  it('renders unlimited time and tokens for an unlimited tenant', async () => {
    const metrics: UsageMetrics = {
      tenantId: 'tenant-test-1',
      subscriptionStatus: 'active',
      isUnlimited: true,
      plan: {
        id: 'plan-enterprise-1',
        name: 'Empresarial',
        slug: 'enterprise',
        monthlyPriceCents: 29900,
        annualPriceCents: 299000,
        tokenLimitInput: -1,
        tokenLimitOutput: -1,
        maxWorkspaces: -1,
        maxSessions: -1,
        storageGb: 100,
        aiTier: 'premium',
      },
      trial: {
        trialEndsAt: null,
        trialUsed: true,
        trialTokensUsed: 1429564,
        maxTrialTokens: -1,
        daysLeft: 0,
        isExpired: false,
      },
      usage: {
        currentPeriodTokensUsed: 7420462,
        totalTokensLimit: -1,
      },
    }

    render(
      <UsageSection
        {...({} as UsageSectionProps)}
        load={async () => metrics}
        t={t}
      />
    )

    // Should display Unlimited for trial/period end
    expect(await screen.findByText('Unlimited')).toBeDefined()
    // Should display unlimited tokens
    expect(screen.getAllByText(/Unlimited/i).length).toBeGreaterThan(0)
  })

  it('renders days left and token limits for standard trial tenant', async () => {
    const metrics: UsageMetrics = {
      tenantId: 'tenant-std-1',
      subscriptionStatus: 'trialing',
      isUnlimited: false,
      plan: null,
      trial: {
        trialEndsAt: new Date(Date.now() + 86400000 * 5).toISOString(),
        trialUsed: false,
        trialTokensUsed: 250000,
        maxTrialTokens: 1000000,
        daysLeft: 5,
        isExpired: false,
      },
      usage: {
        currentPeriodTokensUsed: 0,
        totalTokensLimit: 3000000,
      },
    }

    render(
      <UsageSection
        {...({} as UsageSectionProps)}
        load={async () => metrics}
        t={t}
      />
    )

    expect(await screen.findByText('5 days remaining')).toBeDefined()
  })
})
