/**
 * Troca do JWT do Supabase pela sessão assinada do orquestrador de subdomínios.
 * O orquestrador emite o cookie `sid` no domínio pai e devolve a URL do
 * subdomínio do tenant, que o navegador abre em seguida.
 * @module apps/web/lib/auth/orchestrator-sso
 */

import { t, type TranslationKey } from '../../locales';
import { TENANT_BASE_DOMAIN } from './subdomain-guard';

/** Caminho da troca de sessão no orquestrador. */
export const ORCHESTRATOR_SESSION_PATH = '/api/auth/session-token';

/**
 * Falha de preparação da sessão isolada, com mensagem própria para o formulário.
 * `code` é o código devolvido pelo orquestrador (ex.: `tenant-not-assigned`),
 * ou um código local quando a resposta não trouxe nenhum.
 */
export class WorkspaceSessionError extends Error {
  readonly code: string;
  readonly status: number | undefined;

  constructor(message: string, code = 'unknown', status?: number) {
    super(message);
    this.name = 'WorkspaceSessionError';
    this.code = code;
    this.status = status;
  }
}

/** Códigos conhecidos do orquestrador e do auth-http, e a mensagem de cada um. */
const WORKSPACE_ERROR_KEYS: Record<string, TranslationKey> = {
  'tenant-not-assigned': 'auth.workspace.tenantNotAssigned',
  'username-taken-by-another-user': 'auth.workspace.usernameTaken',
  account_link_required: 'auth.workspace.accountLinkRequired',
  workspace_provisioning_failed: 'auth.workspace.provisioningFailed',
  disabled: 'auth.workspace.disabled',
  pending_review: 'auth.workspace.pendingReview',
  invalid_supabase_jwt: 'auth.workspace.sessionExpired',
  'invalid-or-expired-token': 'auth.workspace.sessionExpired',
  'missing-or-invalid-bearer': 'auth.workspace.sessionExpired',
  'token-user-mismatch': 'auth.workspace.sessionExpired',
  'profile-user-mismatch': 'auth.workspace.sessionExpired',
  sso_unavailable: 'auth.workspace.unavailable',
  'server-misconfigured': 'auth.workspace.unavailable',
};

/** Aceita só códigos curtos e seguros para exibir e registrar. */
const SAFE_CODE = /^[a-z0-9_-]{1,64}$/i;

/**
 * Lê o código de erro do corpo da resposta, sem confiar no formato.
 * @param body - Corpo JSON decodificado, ou undefined.
 * @returns Código seguro, ou null quando ausente/inválido.
 */
export function readOrchestratorErrorCode(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const code = (body as { error?: unknown }).error;
  if (typeof code !== 'string' || !SAFE_CODE.test(code)) return null;
  return code;
}

/**
 * Mensagem traduzida para um código do orquestrador, sempre com o código
 * no final para o usuário repassar ao suporte.
 * @param code - Código de erro (ou null).
 * @param status - Status HTTP, usado quando não há código.
 */
export function workspaceSessionMessage(code: string | null, status?: number): string {
  let key: TranslationKey = 'auth.workspace.generic';
  if (code !== null && WORKSPACE_ERROR_KEYS[code] !== undefined) {
    key = WORKSPACE_ERROR_KEYS[code];
  } else if (status === 401) {
    key = 'auth.workspace.sessionExpired';
  } else if (status !== undefined && status >= 500) {
    key = 'auth.workspace.unavailable';
  }
  const reference = code ?? (status !== undefined ? `http-${status}` : 'unknown');
  return `${t(key)} ${t('auth.workspace.reference', { code: reference })}`;
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/**
 * Monta o endpoint de troca de sessão do subdomínio do tenant.
 * @param tenantSlug - Slug do tenant da conta autenticada.
 * @param baseDomain - Domínio base dos subdomínios.
 * @returns URL absoluta do endpoint do orquestrador.
 */
export function orchestratorSessionEndpoint(
  tenantSlug: string,
  baseDomain: string = TENANT_BASE_DOMAIN,
): string {
  return `https://${tenantSlug}.${baseDomain}${ORCHESTRATOR_SESSION_PATH}`;
}

/**
 * Lê e valida a URL de destino devolvida pelo orquestrador.
 * @param body - Corpo JSON decodificado da resposta.
 * @param baseDomain - Domínio base aceito para o destino.
 * @returns URL de destino https dentro do domínio base, ou null quando inválida.
 */
export function readOrchestratorRedirect(
  body: unknown,
  baseDomain: string = TENANT_BASE_DOMAIN,
): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const redirectUrl = (body as { redirectUrl?: unknown }).redirectUrl;
  if (typeof redirectUrl !== 'string' || redirectUrl === '') return null;
  let url: URL;
  try {
    url = new URL(redirectUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (host !== baseDomain && !host.endsWith(`.${baseDomain}`)) return null;
  return url.toString();
}

/**
 * Troca o token de acesso do Supabase pelo cookie de sessão do orquestrador
 * e retorna a URL de redirecionamento para o subdomínio seguro.
 * @param tenantSlug - Identificador do tenant.
 * @param accessToken - JWT de acesso do Supabase.
 * @param fetchFn - Função fetch a ser utilizada (permite injeção de dependência em testes).
 * @param baseDomain - Domínio base dos subdomínios.
 * @returns URL de destino validada.
 */
export async function exchangeOrchestratorSession(
  tenantSlug: string,
  accessToken: string,
  fetchFn: typeof fetch = fetch,
  baseDomain: string = TENANT_BASE_DOMAIN,
): Promise<string> {
  const endpoint = orchestratorSessionEndpoint(tenantSlug, baseDomain);
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}` },
    credentials: 'include',
  });

  if (!response.ok) {
    const code = readOrchestratorErrorCode(await readJsonSafely(response));
    const status = typeof response.status === 'number' ? response.status : undefined;
    // O código aparece no console e na tela: é o que permite achar a causa
    // real no log do orquestrador em vez de uma mensagem genérica.
    console.warn('[workspace-session] exchange failed', { status, code });
    throw new WorkspaceSessionError(
      workspaceSessionMessage(code, status),
      code ?? (status !== undefined ? `http-${status}` : 'unknown'),
      status,
    );
  }

  const data = await readJsonSafely(response);
  const redirectUrl = readOrchestratorRedirect(data, baseDomain);
  if (redirectUrl === null) {
    console.warn('[workspace-session] invalid redirect from orchestrator');
    throw new WorkspaceSessionError(
      workspaceSessionMessage('invalid-redirect'),
      'invalid-redirect',
      response.status,
    );
  }

  return redirectUrl;
}
