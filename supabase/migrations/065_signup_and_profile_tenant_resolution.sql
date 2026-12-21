-- ============================================================================
-- Migration: 065_signup_and_profile_tenant_resolution.sql
-- Description: Cadastro e resolução de tenant previsíveis para contas novas.
--
-- 1. get_my_profile(): antes pegava a role mais antiga (ORDER BY created_at
--    ASC LIMIT 1), mesmo que apontasse para um tenant apagado/suspenso ou que
--    o usuário fosse só "member" ali. Agora prioriza tenant ativo, depois
--    owner, depois o vínculo mais antigo. Assinatura e campos inalterados
--    (sem DROP), então os REVOKE/GRANT de 025 continuam valendo.
--
-- 2. handle_new_user(): mesma lógica de 045, mas cada falha levanta um motivo
--    explícito (workspace_username_taken, invalid_workspace_username,
--    pro_plan_missing). O Supabase Auth continua respondendo
--    "Database error saving new user" ao navegador, mas o log do Postgres
--    passa a dizer a causa real, e o formulário revalida o username.
--
-- Não altera dados existentes. Rollback: reaplicar 040 (get_my_profile) e 045
-- (handle_new_user).
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _user_id UUID := auth.uid();
  _result JSONB;
BEGIN
  IF _user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'user', jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'full_name', u.full_name,
      'avatar_url', u.avatar_url,
      'whatsapp', u.whatsapp
    ),
    'tenant', CASE
      WHEN t.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'slug', t.slug,
        'status', t.status
      )
    END,
    'role', r.role,
    'is_admin', COALESCE(u.metadata ->> 'is_admin', 'false')::boolean
  )
  INTO _result
  FROM public.users u
  LEFT JOIN public.user_tenant_roles r ON r.user_id = u.id
  LEFT JOIN public.tenants t ON t.id = r.tenant_id
  WHERE u.id = _user_id
  -- Tenant ativo primeiro, depois owner (tenant pessoal), depois o vínculo
  -- mais antigo: a mesma prioridade owner-first de get_current_tenant_id()
  -- (050), sem cair num tenant apagado ou suspenso quando há outro ativo.
  ORDER BY
    (t.status = 'active') DESC NULLS LAST,
    (r.role = 'owner') DESC NULLS LAST,
    r.created_at ASC NULLS LAST
  LIMIT 1;

  RETURN _result;
END;
$$;

COMMENT ON FUNCTION public.get_my_profile() IS
  'Perfil do usuário autenticado com o tenant resolvido: ativo primeiro, owner primeiro, vínculo mais antigo.';

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  _full_name TEXT;
  _whatsapp TEXT;
  _avatar_url TEXT;
  _personal_tenant_id UUID;
  _pro_plan_id UUID;
  _base_slug TEXT;
  _slug TEXT;
BEGIN
  _full_name := NEW.raw_user_meta_data->>'full_name';
  _avatar_url := NEW.raw_user_meta_data->>'avatar_url';
  _whatsapp := NEW.raw_user_meta_data->>'whatsapp';
  _slug := NEW.raw_user_meta_data->>'username';

  IF _slug IS NOT NULL AND _slug !~ '^[a-z0-9][a-z0-9-]{2,28}[a-z0-9]$' THEN
    RAISE EXCEPTION 'invalid_workspace_username: %', _slug
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.users (id, email, full_name, avatar_url, whatsapp, created_at, updated_at)
  VALUES (NEW.id, NEW.email, COALESCE(_full_name, split_part(NEW.email, '@', 1)),
          _avatar_url, _whatsapp, NOW(), NOW())
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, public.users.full_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url),
    whatsapp = COALESCE(EXCLUDED.whatsapp, public.users.whatsapp),
    updated_at = NOW();

  IF EXISTS (SELECT 1 FROM public.user_tenant_roles WHERE user_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT id INTO _pro_plan_id FROM public.plans WHERE slug = 'pro' LIMIT 1;
  IF _pro_plan_id IS NULL THEN
    RAISE EXCEPTION 'pro_plan_missing: plano Pro nao encontrado para inicializacao do tenant pessoal'
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Existing non-signup auth providers without a username retain the old
  -- generated fallback. Signup-created users preserve auth.users metadata.
  IF _slug IS NULL OR _slug = '' THEN
    _base_slug := lower(regexp_replace(
      COALESCE(NULLIF(split_part(NEW.email, '@', 1), ''), 'workspace'),
      '[^a-z0-9]+', '-', 'g'));
    _base_slug := trim(both '-' from _base_slug);
    IF _base_slug = '' THEN _base_slug := 'workspace'; END IF;
    _slug := left(_base_slug, 40) || '-' || substr(replace(NEW.id::text, '-', ''), 1, 8);
  END IF;

  BEGIN
    INSERT INTO public.tenants (
      name, slug, status, subscription_status, plan_id,
      trial_used, trial_ends_at, trial_tokens_used, current_period_tokens_used, metadata
    ) VALUES (
      format('%s Workspace', COALESCE(NULLIF(_full_name, ''), split_part(NEW.email, '@', 1), 'Novo')),
      _slug,
      'active',
      'trialing',
      _pro_plan_id,
      false,
      timezone('utc'::text, now()) + interval '7 days',
      0,
      0,
      jsonb_build_object('created_by_trigger', true, 'owner_user_id', NEW.id)
    )
    RETURNING id INTO _personal_tenant_id;
  EXCEPTION WHEN unique_violation THEN
    -- Outro cadastro tomou o slug entre a checagem do formulário e o envio.
    -- O Supabase Auth devolve só "Database error saving new user"; o motivo
    -- explícito fica no log do Postgres e o formulário revalida o slug.
    RAISE EXCEPTION 'workspace_username_taken: %', _slug
      USING ERRCODE = 'unique_violation',
            HINT = 'is_tenant_slug_available() returned true before signup, but the slug was taken before the insert.';
  END;

  INSERT INTO public.user_tenant_roles (user_id, tenant_id, role)
  VALUES (NEW.id, _personal_tenant_id, 'owner')
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END
$function$;

COMMENT ON FUNCTION public.handle_new_user() IS
  'Cria o perfil e o tenant pessoal no signup; levanta workspace_username_taken, invalid_workspace_username ou pro_plan_missing com motivo explícito; ignora metadata de convite.';

COMMIT;
