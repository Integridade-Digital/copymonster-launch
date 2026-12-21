/** Troca de sessão com o orquestrador: endpoint e validação do destino devolvido. */

import { describe, expect, it, vi } from 'vitest'
import {
  exchangeOrchestratorSession,
  orchestratorSessionEndpoint,
  readOrchestratorErrorCode,
  readOrchestratorRedirect,
  workspaceSessionMessage,
  WorkspaceSessionError,
} from '../src/lib/auth/orchestrator-sso'
import { isSignupDatabaseError, formatAuthError } from '../src/lib/auth/auth-error-utils'

describe('orchestratorSessionEndpoint', () => {
  it('targets the tenant subdomain session route', () => {
    expect(orchestratorSessionEndpoint('acme')).toBe(
      'https://acme.copymonster.co/api/auth/session-token',
    )
  })
})

describe('readOrchestratorRedirect', () => {
  it('accepts an https tenant subdomain returned by the orchestrator', () => {
    expect(readOrchestratorRedirect({ redirectUrl: 'https://acme.copymonster.co/' }))
      .toBe('https://acme.copymonster.co/')
  })

  it('rejects missing, malformed, non-https, and foreign destinations', () => {
    expect(readOrchestratorRedirect(null)).toBeNull()
    expect(readOrchestratorRedirect({})).toBeNull()
    expect(readOrchestratorRedirect({ redirectUrl: '/workspace' })).toBeNull()
    expect(readOrchestratorRedirect({ redirectUrl: 'http://acme.copymonster.co/' })).toBeNull()
    expect(readOrchestratorRedirect({ redirectUrl: 'https://acme.evil.example/' })).toBeNull()
  })
})

describe('exchangeOrchestratorSession', () => {
  it('performs POST request with credentials and returns valid redirectUrl', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ redirectUrl: 'https://acme.copymonster.co/' }),
    })

    const result = await exchangeOrchestratorSession(
      'acme',
      'supabase-mock-jwt',
      mockFetch as unknown as typeof fetch,
    )

    expect(result).toBe('https://acme.copymonster.co/')
    expect(mockFetch).toHaveBeenCalledWith(
      'https://acme.copymonster.co/api/auth/session-token',
      {
        method: 'POST',
        headers: { authorization: 'Bearer supabase-mock-jwt' },
        credentials: 'include',
      },
    )
  })

  it('throws WorkspaceSessionError when HTTP response is not ok', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'unauthorized' }),
    })

    await expect(
      exchangeOrchestratorSession('acme', 'token', mockFetch as unknown as typeof fetch),
    ).rejects.toThrow(WorkspaceSessionError)
  })

  it('throws WorkspaceSessionError when orchestrator returns invalid redirect', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ redirectUrl: 'https://malicious.com/' }),
    })

    await expect(
      exchangeOrchestratorSession('acme', 'token', mockFetch as unknown as typeof fetch),
    ).rejects.toThrow(WorkspaceSessionError)
  })
})

describe('orchestrator error codes', () => {
  it('reads only short, safe error codes from the response body', () => {
    expect(readOrchestratorErrorCode({ error: 'tenant-not-assigned' })).toBe('tenant-not-assigned')
    expect(readOrchestratorErrorCode({ error: 'account_link_required' })).toBe('account_link_required')
    expect(readOrchestratorErrorCode({ error: '<script>alert(1)</script>' })).toBeNull()
    expect(readOrchestratorErrorCode({ error: 42 })).toBeNull()
    expect(readOrchestratorErrorCode(undefined)).toBeNull()
  })

  it('maps each known code to its own message and keeps the code visible', () => {
    const notAssigned = workspaceSessionMessage('tenant-not-assigned', 403)
    const taken = workspaceSessionMessage('username-taken-by-another-user', 403)
    expect(notAssigned).toContain('no workspace linked')
    expect(notAssigned).toContain('tenant-not-assigned')
    expect(taken).toContain('already linked to another account')
    expect(taken).not.toBe(notAssigned)
  })

  it('falls back by HTTP status when there is no code', () => {
    expect(workspaceSessionMessage(null, 401)).toContain('session has expired')
    expect(workspaceSessionMessage(null, 502)).toContain('temporarily unavailable')
    expect(workspaceSessionMessage(null, 502)).toContain('http-502')
  })

  it.each([
    ['tenant-not-assigned', 403],
    ['username-taken-by-another-user', 403],
    ['account_link_required', 409],
    ['workspace_provisioning_failed', 503],
  ])('surfaces %s from the orchestrator on the error', async (code, status) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const mockFetch = vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ error: code }) })
    const error = await exchangeOrchestratorSession('acme', 'token', mockFetch as unknown as typeof fetch)
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(WorkspaceSessionError)
    expect((error as WorkspaceSessionError).code).toBe(code)
    expect((error as WorkspaceSessionError).status).toBe(status)
    expect((error as Error).message).toContain(code)
    expect(warn).toHaveBeenCalledWith('[workspace-session] exchange failed', { status, code })
    warn.mockRestore()
  })

  it('still fails cleanly when the error body is not JSON', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => { throw new SyntaxError('Unexpected token <') },
    })
    const error = await exchangeOrchestratorSession('acme', 'token', mockFetch as unknown as typeof fetch)
      .catch((e: unknown) => e)
    expect((error as WorkspaceSessionError).code).toBe('http-502')
    warn.mockRestore()
  })
})

describe('signup trigger failures', () => {
  it('recognises the Supabase Auth trigger failure', () => {
    expect(isSignupDatabaseError({ message: 'Database error saving new user' })).toBe(true)
    expect(isSignupDatabaseError(new Error('Invalid login credentials'))).toBe(false)
  })

  it('shows a specific message instead of the generic fallback', () => {
    expect(formatAuthError({ message: 'Database error saving new user' }, 'Error creating account.'))
      .toContain('could not create your account')
  })
})
