-- ============================================================================
-- Migration 064: Unlimited Quotas and Lifetimes for Admin & Test Accounts
--
-- Garante que:
-- 1. O plano 'enterprise' (Empresarial) possui cotas de tokens e recursos
--    ilimitados (-1) e suporte completo.
-- 2. Os tenants 'funel' (Admin mestre) e 'funnels' (Conta de testes oficial)
--    possuem plano empresarial com assinatura ativa, sem expiração de tempo
--    (trial_ends_at = NULL).
-- 3. A RPC `check_tenant_quota(UUID)` nunca bloqueia contas 'funel', 'funnels'
--    ou planos 'enterprise' / ilimitados (-1), nem por tempo nem por cota de tokens.
-- 4. A RPC `get_my_tenant_metrics(UUID)` reporta `is_unlimited = true`,
--    `trial_ends_at = NULL`, e limites ilimitados (-1) para 'funel', 'funnels'
--    e 'enterprise', evitando fallbacks visuais indevidos.
-- 5. A RPC `increment_my_tenant_token_usage` continua contabilizando o consumo
--    sem jamais marcar 'trial_expired' nessas contas.
-- ============================================================================

BEGIN;

-- 1. Garantir/atualizar o plano enterprise como ilimitado (-1)
INSERT INTO public.plans (
  slug, name, price_cents, monthly_price_cents, annual_price_cents,
  token_limit_input, token_limit_output, max_workspaces, max_sessions,
  storage_gb, ai_tier, max_positioning_mappings, features
)
VALUES (
  'enterprise', 'Empresarial', 29900, 29900, 299000,
  -1, -1, -1, -1,
  100, 'premium', 500,
  '{"unlimited_everything", "dedicated_support", "sla", "audit_logs"}'::text[]
)
ON CONFLICT (slug) DO UPDATE SET
  token_limit_input = -1,
  token_limit_output = -1,
  max_workspaces = -1,
  max_sessions = -1,
  max_positioning_mappings = 500;

-- 2. Atualizar tenants 'funel' e 'funnels' para plano enterprise ativo e perpétuo
UPDATE public.tenants
SET
  plan_id = (SELECT id FROM public.plans WHERE slug = 'enterprise' LIMIT 1),
  subscription_status = 'active',
  trial_ends_at = NULL,
  trial_used = true,
  updated_at = timezone('utc'::text, now())
WHERE slug IN ('funel', 'funnels');

-- 3. Atualizar check_tenant_quota
CREATE OR REPLACE FUNCTION public.check_tenant_quota(p_tenant_id UUID)
RETURNS TABLE (
  allowed BOOLEAN,
  reason TEXT,
  remaining_tokens BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _status TEXT;
  _slug TEXT;
  _trial_ends_at TIMESTAMPTZ;
  _trial_tokens BIGINT;
  _period_tokens BIGINT;
  _plan_id UUID;
  _limit_input BIGINT;
  _limit_output BIGINT;
  _used BIGINT;
  _ceiling BIGINT;
  _plan_slug TEXT;
BEGIN
  SELECT t.subscription_status,
         t.slug,
         t.trial_ends_at,
         t.trial_tokens_used,
         t.current_period_tokens_used,
         t.plan_id
    INTO _status, _slug, _trial_ends_at, _trial_tokens, _period_tokens, _plan_id
  FROM public.tenants t
  WHERE t.id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'tenant_not_found'::TEXT, 0::BIGINT;
    RETURN;
  END IF;

  -- Contas admin mestre ('funel') e teste oficial ('funnels') são sempre ilimitadas
  IF _slug IN ('funel', 'funnels') THEN
    RETURN QUERY SELECT TRUE, 'ok'::TEXT, (-1)::BIGINT;
    RETURN;
  END IF;

  -- Resolver plano
  SELECT p.slug, p.token_limit_input, p.token_limit_output
    INTO _plan_slug, _limit_input, _limit_output
  FROM public.plans p
  WHERE p.id = _plan_id;

  -- Plano enterprise é ilimitado em tokens e tempo
  IF _plan_slug = 'enterprise' THEN
    RETURN QUERY SELECT TRUE, 'ok'::TEXT, (-1)::BIGINT;
    RETURN;
  END IF;

  -- Verificação de status
  IF _status IS NULL OR _status NOT IN ('active', 'trialing', 'trial') THEN
    RETURN QUERY SELECT
      FALSE,
      ('subscription_inactive:' || COALESCE(_status, 'unknown'))::TEXT,
      0::BIGINT;
    RETURN;
  END IF;

  -- Trial
  IF _status IN ('trialing', 'trial') THEN
    IF _trial_ends_at IS NOT NULL AND _trial_ends_at < timezone('utc'::text, now()) THEN
      RETURN QUERY SELECT FALSE, 'trial_expired'::TEXT, 0::BIGINT;
      RETURN;
    END IF;
    _used := COALESCE(_trial_tokens, 0);
    _ceiling := 1000000;
  ELSE
    -- Assinatura ativa
    IF _plan_slug IS NULL THEN
      RETURN QUERY SELECT FALSE, 'no_plan'::TEXT, 0::BIGINT;
      RETURN;
    END IF;

    -- Limites <= 0 ou -1 significam ilimitado
    IF (COALESCE(_limit_input, 0) <= 0 AND COALESCE(_limit_output, 0) <= 0) THEN
      RETURN QUERY SELECT TRUE, 'ok'::TEXT, (-1)::BIGINT;
      RETURN;
    END IF;

    _ceiling := COALESCE(_limit_input, 0) + COALESCE(_limit_output, 0);
    _used := COALESCE(_period_tokens, 0);
  END IF;

  IF _used >= _ceiling THEN
    RETURN QUERY SELECT FALSE, 'quota_exceeded'::TEXT, 0::BIGINT;
  ELSE
    RETURN QUERY SELECT TRUE, 'ok'::TEXT, GREATEST(_ceiling - _used, 0)::BIGINT;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.check_tenant_quota(UUID) IS
  'Gate fail-closed de assinatura e cota de tokens por tenant; contas funel, funnels e enterprise são ilimitadas; service_role apenas';

REVOKE ALL ON FUNCTION public.check_tenant_quota(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_tenant_quota(UUID) TO service_role;

-- 4. Atualizar get_my_tenant_metrics
CREATE OR REPLACE FUNCTION public.get_my_tenant_metrics(p_tenant_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _tenant_id UUID;
  _result JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT r.tenant_id
    INTO _tenant_id
  FROM public.user_tenant_roles r
  WHERE r.user_id = auth.uid()
  ORDER BY r.created_at ASC
  LIMIT 1;

  IF _tenant_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_tenant_id IS NOT NULL AND p_tenant_id <> _tenant_id THEN
    IF NOT public.is_admin_or_owner() THEN
      RAISE EXCEPTION 'Acesso negado: impossível consultar métricas de outro tenant.';
    END IF;
    _tenant_id := p_tenant_id;
  END IF;

  SELECT jsonb_build_object(
    'tenant', jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'slug', t.slug,
      'status', t.status,
      'subscription_status', CASE
        WHEN t.slug IN ('funel', 'funnels') THEN 'active'
        ELSE t.subscription_status
      END,
      'plan_id', t.plan_id,
      'trial_ends_at', CASE
        WHEN t.slug IN ('funel', 'funnels') OR p.slug = 'enterprise' THEN NULL
        ELSE t.trial_ends_at
      END,
      'trial_used', t.trial_used,
      'trial_tokens_used', t.trial_tokens_used,
      'current_period_tokens_used', t.current_period_tokens_used,
      'stripe_customer_id', t.stripe_customer_id,
      'created_at', t.created_at,
      'is_unlimited', (t.slug IN ('funel', 'funnels') OR p.slug = 'enterprise' OR (COALESCE(p.token_limit_input, 0) <= 0 AND COALESCE(p.token_limit_output, 0) <= 0))
    ),
    'plan', CASE
      WHEN p.id IS NULL AND t.slug NOT IN ('funel', 'funnels') THEN NULL
      ELSE jsonb_build_object(
        'id', COALESCE(p.id, '00000000-0000-0000-0000-000000000004'::uuid),
        'name', COALESCE(p.name, 'Empresarial'),
        'slug', COALESCE(p.slug, 'enterprise'),
        'monthly_price_cents', COALESCE(p.monthly_price_cents, 29900),
        'annual_price_cents', COALESCE(p.annual_price_cents, 299000),
        'token_limit_input', CASE WHEN t.slug IN ('funel', 'funnels') OR p.slug = 'enterprise' THEN -1 ELSE p.token_limit_input END,
        'token_limit_output', CASE WHEN t.slug IN ('funel', 'funnels') OR p.slug = 'enterprise' THEN -1 ELSE p.token_limit_output END,
        'max_workspaces', CASE WHEN t.slug IN ('funel', 'funnels') OR p.slug = 'enterprise' THEN -1 ELSE p.max_workspaces END,
        'max_sessions', CASE WHEN t.slug IN ('funel', 'funnels') OR p.slug = 'enterprise' THEN -1 ELSE p.max_sessions END,
        'storage_gb', COALESCE(p.storage_gb, 100),
        'ai_tier', COALESCE(p.ai_tier, 'premium')
      )
    END
  )
  INTO _result
  FROM public.tenants t
  LEFT JOIN public.plans p ON p.id = t.plan_id
  WHERE t.id = _tenant_id;

  RETURN _result;
END;
$$;

COMMENT ON FUNCTION public.get_my_tenant_metrics(UUID) IS
  'Tenant e plano do próprio chamador (auth.uid()), para métricas, billing e leitura local de cota; funel, funnels e enterprise marcados como is_unlimited';

REVOKE ALL ON FUNCTION public.get_my_tenant_metrics(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_tenant_metrics(UUID) TO authenticated;

-- 5. Atualizar increment_my_tenant_token_usage
CREATE OR REPLACE FUNCTION public.increment_my_tenant_token_usage(
  p_tokens BIGINT,
  p_tenant_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _tenant_id UUID;
  _slug TEXT;
  _plan_slug TEXT;
BEGIN
  IF p_tokens IS NULL OR p_tokens <= 0 THEN
    RETURN;
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT r.tenant_id
    INTO _tenant_id
  FROM public.user_tenant_roles r
  WHERE r.user_id = auth.uid()
  ORDER BY r.created_at ASC
  LIMIT 1;

  IF _tenant_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: tenant não identificado.' USING ERRCODE = '42501';
  END IF;

  IF p_tenant_id IS NOT NULL AND p_tenant_id <> _tenant_id THEN
    IF NOT public.is_admin_or_owner() THEN
      RAISE EXCEPTION 'Acesso negado: impossível registrar uso em outro tenant.' USING ERRCODE = '42501';
    END IF;
    _tenant_id := p_tenant_id;
  END IF;

  SELECT t.slug, p.slug
    INTO _slug, _plan_slug
  FROM public.tenants t
  LEFT JOIN public.plans p ON p.id = t.plan_id
  WHERE t.id = _tenant_id;

  -- Contas admin/teste ('funel', 'funnels') ou plano enterprise: acumula uso sem alterar status
  IF _slug IN ('funel', 'funnels') OR _plan_slug = 'enterprise' THEN
    UPDATE public.tenants
    SET
      current_period_tokens_used = current_period_tokens_used + p_tokens,
      subscription_status = 'active',
      trial_ends_at = NULL,
      updated_at = timezone('utc'::text, now())
    WHERE id = _tenant_id;
    RETURN;
  END IF;

  UPDATE public.tenants
  SET
    current_period_tokens_used = current_period_tokens_used + p_tokens,
    trial_tokens_used = CASE
      WHEN subscription_status = 'trialing'
        AND (trial_ends_at IS NULL OR trial_ends_at >= timezone('utc'::text, now()))
      THEN trial_tokens_used + p_tokens
      ELSE trial_tokens_used
    END,
    subscription_status = CASE
      WHEN subscription_status = 'trialing'
        AND trial_ends_at IS NOT NULL
        AND trial_ends_at < timezone('utc'::text, now())
      THEN 'trial_expired'
      WHEN subscription_status = 'trialing' AND (trial_tokens_used + p_tokens) >= 1000000
      THEN 'trial_expired'
      ELSE subscription_status
    END,
    updated_at = timezone('utc'::text, now())
  WHERE id = _tenant_id;
END;
$$;

COMMENT ON FUNCTION public.increment_my_tenant_token_usage(BIGINT, UUID) IS
  'Incrementa atomicamente o consumo de tokens do tenant; funel, funnels e enterprise não expiram';

REVOKE ALL ON FUNCTION public.increment_my_tenant_token_usage(BIGINT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_my_tenant_token_usage(BIGINT, UUID) TO authenticated;

COMMIT;
