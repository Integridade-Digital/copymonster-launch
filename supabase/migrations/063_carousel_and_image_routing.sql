-- ============================================================================
-- Migration: 063_carousel_and_image_routing.sql
-- Description: Suporte à Fase 1 de Geração de Carrosséis e Imagens por IA.
--              - Expande save_platform_model_routing() com imageProvider, imageModel, imageCredentialRef.
--              - Cria tabela tenant_carousel_jobs com RLS para isolamento estrito por tenant.
--              - Cria RPC refund_tenant_token_usage() para estorno atômico em caso de falha.
-- ============================================================================

BEGIN;

-- 1. Expansão do RPC save_platform_model_routing
CREATE OR REPLACE FUNCTION public.save_platform_model_routing(p_policy jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin_or_owner() THEN
    RAISE EXCEPTION 'Platform administrator required' USING ERRCODE = '42501';
  END IF;
  IF p_policy IS NULL OR jsonb_typeof(p_policy) <> 'object'
    OR NOT (p_policy ?& ARRAY['primaryProvider', 'primaryModel', 'fallbackProvider', 'fallbackModel', 'fallbackPolicy'])
    OR (p_policy - ARRAY['primaryProvider', 'primaryModel', 'fallbackProvider', 'fallbackModel', 'fallbackPolicy', 'imageProvider', 'imageModel', 'imageCredentialRef']) <> '{}'::jsonb
    OR jsonb_typeof(p_policy->'primaryProvider') <> 'string'
    OR jsonb_typeof(p_policy->'primaryModel') <> 'string'
    OR jsonb_typeof(p_policy->'fallbackProvider') <> 'string'
    OR jsonb_typeof(p_policy->'fallbackModel') <> 'string'
    OR jsonb_typeof(p_policy->'fallbackPolicy') <> 'object' THEN
    RAISE EXCEPTION 'Invalid platform model routing' USING ERRCODE = '22023';
  END IF;
  IF NOT ((p_policy->'fallbackPolicy') ?& ARRAY['enabled', 'maxAttempts', 'timeoutMs'])
    OR ((p_policy->'fallbackPolicy') - ARRAY['enabled', 'maxAttempts', 'timeoutMs']) <> '{}'::jsonb
    OR jsonb_typeof(p_policy->'fallbackPolicy'->'enabled') <> 'boolean'
    OR COALESCE(p_policy->'fallbackPolicy'->>'maxAttempts', '') !~ '^[1-9][0-9]{0,8}$'
    OR COALESCE(p_policy->'fallbackPolicy'->>'timeoutMs', '') !~ '^[1-9][0-9]{0,8}$'
    OR char_length(p_policy->>'primaryProvider') > 256
    OR char_length(p_policy->>'primaryModel') > 256
    OR char_length(p_policy->>'fallbackProvider') > 256
    OR char_length(p_policy->>'fallbackModel') > 256
    OR ((p_policy->>'primaryProvider' = '') <> (p_policy->>'primaryModel' = ''))
    OR ((p_policy->>'fallbackProvider' = '') <> (p_policy->>'fallbackModel' = '')) THEN
    RAISE EXCEPTION 'Invalid platform model routing' USING ERRCODE = '22023';
  END IF;

  -- Validação dos campos de roteamento de imagens (quando fornecidos)
  IF (p_policy ? 'imageProvider' AND (jsonb_typeof(p_policy->'imageProvider') <> 'string' OR char_length(p_policy->>'imageProvider') > 256))
    OR (p_policy ? 'imageModel' AND (jsonb_typeof(p_policy->'imageModel') <> 'string' OR char_length(p_policy->>'imageModel') > 256))
    OR (p_policy ? 'imageCredentialRef' AND (jsonb_typeof(p_policy->'imageCredentialRef') <> 'string' OR char_length(p_policy->>'imageCredentialRef') > 256)) THEN
    RAISE EXCEPTION 'Invalid platform model routing: invalid image routing fields' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.platform_model_routing (singleton, policy) VALUES (true, p_policy)
  ON CONFLICT (singleton) DO UPDATE SET policy = EXCLUDED.policy;
END;
$$;

REVOKE ALL ON FUNCTION public.save_platform_model_routing(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_platform_model_routing(jsonb) TO authenticated;

-- 2. Tabela de jobs de carrossel por tenant
CREATE TABLE IF NOT EXISTS public.tenant_carousel_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'generating_images', 'composing', 'completed', 'failed')),
  slide_count INT NOT NULL DEFAULT 0,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  tokens_charged BIGINT NOT NULL DEFAULT 0,
  tokens_refunded BIGINT NOT NULL DEFAULT 0,
  slides_data JSONB NOT NULL DEFAULT '[]'::jsonb,
  caption TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.tenant_carousel_jobs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'tenant_carousel_jobs' AND policyname = 'tenant_carousel_jobs_select_policy'
  ) THEN
    CREATE POLICY tenant_carousel_jobs_select_policy
      ON public.tenant_carousel_jobs
      FOR SELECT
      TO authenticated
      USING (
        tenant_id IN (
          SELECT tenant_id FROM public.user_tenant_roles WHERE user_id = auth.uid()
        ) OR public.is_admin_or_owner()
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'tenant_carousel_jobs' AND policyname = 'tenant_carousel_jobs_insert_policy'
  ) THEN
    CREATE POLICY tenant_carousel_jobs_insert_policy
      ON public.tenant_carousel_jobs
      FOR INSERT
      TO authenticated
      WITH CHECK (
        tenant_id IN (
          SELECT tenant_id FROM public.user_tenant_roles WHERE user_id = auth.uid()
        ) OR public.is_admin_or_owner()
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'tenant_carousel_jobs' AND policyname = 'tenant_carousel_jobs_update_policy'
  ) THEN
    CREATE POLICY tenant_carousel_jobs_update_policy
      ON public.tenant_carousel_jobs
      FOR UPDATE
      TO authenticated
      USING (
        tenant_id IN (
          SELECT tenant_id FROM public.user_tenant_roles WHERE user_id = auth.uid()
        ) OR public.is_admin_or_owner()
      );
  END IF;
END $$;

GRANT ALL ON public.tenant_carousel_jobs TO authenticated, service_role;

-- 3. RPC de estorno de tokens (refund_tenant_token_usage)
CREATE OR REPLACE FUNCTION public.refund_tenant_token_usage(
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
BEGIN
  IF auth.uid() IS NULL AND current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Não autorizado: chamador sem identidade.';
  END IF;
  IF p_tokens IS NULL OR p_tokens <= 0 THEN
    RAISE EXCEPTION 'Quantidade de tokens a estornar deve ser um número positivo.';
  END IF;

  IF p_tenant_id IS NOT NULL THEN
    _tenant_id := p_tenant_id;
  ELSE
    SELECT r.tenant_id
      INTO _tenant_id
    FROM public.user_tenant_roles r
    WHERE r.user_id = auth.uid()
    ORDER BY r.created_at ASC
    LIMIT 1;
  END IF;

  IF _tenant_id IS NULL THEN
    RAISE EXCEPTION 'Não autorizado: tenant não localizado.';
  END IF;

  UPDATE public.tenants
  SET
    current_period_tokens_used = GREATEST(0, current_period_tokens_used - p_tokens),
    trial_tokens_used = CASE
      WHEN subscription_status = 'trialing' OR subscription_status = 'trial_expired'
      THEN GREATEST(0, trial_tokens_used - p_tokens)
      ELSE trial_tokens_used
    END,
    subscription_status = CASE
      WHEN subscription_status = 'trial_expired'
        AND (trial_ends_at IS NULL OR trial_ends_at >= timezone('utc'::text, now()))
        AND (trial_tokens_used - p_tokens) < 1000000
      THEN 'trialing'
      ELSE subscription_status
    END,
    updated_at = timezone('utc'::text, now())
  WHERE id = _tenant_id;
END;
$$;

COMMENT ON FUNCTION public.refund_tenant_token_usage(BIGINT, UUID) IS
  'Estorna consumo de tokens no tenant em caso de falha de job de imagem ou carrossel.';

REVOKE ALL ON FUNCTION public.refund_tenant_token_usage(BIGINT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_tenant_token_usage(BIGINT, UUID) TO authenticated, service_role;

COMMIT;
