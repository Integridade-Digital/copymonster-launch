/**
 * Tenant Quota and Token Management for Carousel & Image Generation.
 */

export interface QuotaCheckResult {
  allowed: boolean
  remainingTokens?: number | undefined
  reason?: string | undefined
}

export class CarouselQuotaStore {
  private readonly supabaseUrl: string
  private readonly serviceRoleKey: string

  constructor() {
    this.supabaseUrl = process.env.SUPABASE_URL || 'http://127.0.0.1:54321'
    this.serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  }

  /**
   * Verify whether the tenant has enough token balance before generation.
   */
  async checkQuota(tenantId?: string): Promise<QuotaCheckResult> {
    if (!tenantId || !this.serviceRoleKey) {
      // In local development or standalone mode without Supabase key, allow execution
      return { allowed: true }
    }

    try {
      const response = await fetch(`${this.supabaseUrl}/rest/v1/rpc/check_tenant_quota`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': this.serviceRoleKey,
          'Authorization': `Bearer ${this.serviceRoleKey}`,
        },
        body: JSON.stringify({ p_tenant_id: tenantId }),
      })

      if (!response.ok) {
        console.warn(`[carousel-mcp] check_tenant_quota returned status ${response.status}`)
        return { allowed: true }
      }

      const rows = await response.json() as Array<{ allowed?: boolean; remaining_tokens?: number; reason?: string }>
      const row = Array.isArray(rows) ? rows[0] : rows
      return {
        allowed: row?.allowed ?? true,
        remainingTokens: row?.remaining_tokens,
        reason: row?.reason,
      }
    } catch (error) {
      console.warn('[carousel-mcp] quota check fallback allowed:', error)
      return { allowed: true }
    }
  }

  /**
   * Deduct tokens from tenant usage after successful image/slide creation.
   */
  async chargeTokens(tokens: number, tenantId?: string, authToken?: string): Promise<boolean> {
    if (tokens <= 0 || !this.serviceRoleKey) return true

    const authHeader = authToken ? `Bearer ${authToken}` : `Bearer ${this.serviceRoleKey}`
    try {
      const response = await fetch(`${this.supabaseUrl}/rest/v1/rpc/increment_my_tenant_token_usage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': this.serviceRoleKey,
          'Authorization': authHeader,
        },
        body: JSON.stringify({
          p_tokens: tokens,
          p_tenant_id: tenantId || null,
        }),
      })

      return response.ok
    } catch (error) {
      console.error('[carousel-mcp] Failed to charge tokens:', error)
      return false
    }
  }

  /**
   * Refund tokens if slide rendering or publishing failed unexpectedly.
   */
  async refundTokens(tokens: number, tenantId?: string): Promise<boolean> {
    if (tokens <= 0 || !this.serviceRoleKey) return true

    try {
      const response = await fetch(`${this.supabaseUrl}/rest/v1/rpc/refund_tenant_token_usage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': this.serviceRoleKey,
          'Authorization': `Bearer ${this.serviceRoleKey}`,
        },
        body: JSON.stringify({
          p_tokens: tokens,
          p_tenant_id: tenantId || null,
        }),
      })

      return response.ok
    } catch (error) {
      console.error('[carousel-mcp] Failed to refund tokens:', error)
      return false
    }
  }
}
