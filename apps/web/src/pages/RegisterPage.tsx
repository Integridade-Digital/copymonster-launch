import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth, formatAuthError, isSignupDatabaseError, supabaseClient } from '../lib/auth'
import { t } from '../locales'

/**
 * New user registration.
 * Fields: Full name, Email, WhatsApp (international format), Password.
 */
export function RegisterPage() {
  const { signUp } = useAuth()

  const [formData, setFormData] = useState({
    fullName: '',
    username: '',
    email: '',
    whatsapp: '',
    password: '',
    confirmPassword: '',
  })

  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [awaitingEmail, setAwaitingEmail] = useState<string | null>(null)
  const [isResending, setIsResending] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [resendFeedback, setResendFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [slugAvailability, setSlugAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error'>('idle')
  const [acceptedTerms, setAcceptedTerms] = useState(false)

  // Signup always opens dark, regardless of the stored or system preference.
  useEffect(() => {
    document.body.setAttribute('data-ds-dark-theme', '')
    document.documentElement.style.colorScheme = 'dark'
  }, [])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setFormData(current => ({ ...current, [name]: name === 'username' ? value.toLowerCase() : value }))
    if (name === 'username') setSlugAvailability('idle')
    setError(null)
  }

  useEffect(() => {
    const slug = formData.username.trim()
    if (!slug) {
      setSlugAvailability('idle')
      return
    }
    const slugRegex = /^[a-z0-9][a-z0-9-]{2,28}[a-z0-9]$/
    if (!slugRegex.test(slug)) {
      setSlugAvailability('invalid')
      return
    }

    let cancelled = false
    setSlugAvailability('checking')
    const timeout = setTimeout(async () => {
      try {
        const { data, error: rpcError } = await supabaseClient.rpc('is_tenant_slug_available', { p_slug: slug })
        if (rpcError) throw rpcError
        if (!cancelled) setSlugAvailability(data ? 'available' : 'taken')
      } catch {
        if (!cancelled) setSlugAvailability('error')
      }
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timeout)
    }
  }, [formData.username])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!formData.fullName || !formData.username || !formData.email || !formData.whatsapp || !formData.password) {
      setError('Please fill in all required fields')
      return
    }

    const slugRegex = /^[a-z0-9][a-z0-9-]{2,28}[a-z0-9]$/
    if (!slugRegex.test(formData.username) || slugAvailability !== 'available') {
      setError(slugAvailability === 'taken' ? 'This username is already in use.' : 'Enter an available username using 4–30 lowercase letters, numbers, or hyphens.')
      return
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match')
      return
    }

    if (formData.password.length < 8 || !/[0-9]/.test(formData.password) || !/[A-Za-z]/.test(formData.password)) {
      setError('Password must be at least 8 characters, with 1 number and 1 letter')
      return
    }

    const whatsappRegex = /^\+[1-9]\d{9,14}$/
    if (!whatsappRegex.test(formData.whatsapp)) {
      setError('WhatsApp must be in international format (e.g. +1234567890)')
      return
    }

    if (!acceptedTerms) {
      setError('You must accept the Terms of Service, AI Policy, and Privacy Policy to create an account.')
      return
    }

    setIsLoading(true)

    try {
      const { error: signUpError } = await signUp(
        formData.email,
        formData.password,
        formData.fullName,
        formData.whatsapp,
        formData.username,
      )

      if (signUpError) throw signUpError

      setAwaitingEmail(formData.email)
    } catch (err: unknown) {
      // O gatilho de cadastro aborta com uma mensagem genérica do Supabase.
      // A causa mais comum é outro cadastro ter tomado o username entre a
      // checagem e o envio: confirma de novo para mostrar a mensagem certa.
      if (isSignupDatabaseError(err)) {
        let taken = false
        try {
          const { data } = await supabaseClient.rpc('is_tenant_slug_available', { p_slug: formData.username })
          taken = data === false
        } catch {}
        if (taken) {
          setSlugAvailability('taken')
          setError(t('auth.error.usernameTaken'))
        } else {
          setError(t('auth.error.signupDatabase'))
        }
      } else {
        setError(formatAuthError(err, 'Error creating account. Please try again.'))
      }
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (cooldown <= 0) return
    const id = setTimeout(() => { setCooldown(cooldown - 1) }, 1000)
    return () => { clearTimeout(id) }
  }, [cooldown])

  const handleResend = async () => {
    if (awaitingEmail === null || isResending || cooldown > 0) return
    setIsResending(true)
    setResendFeedback(null)
    try {
      const { error } = await supabaseClient.auth.resend({ type: 'signup', email: awaitingEmail })
      if (error) throw error
      setResendFeedback({ type: 'success', message: 'Confirmation email sent. Check your inbox.' })
      setCooldown(30)
    } catch (err: unknown) {
      setResendFeedback({ type: 'error', message: formatAuthError(err, 'Could not resend the email. Try again shortly.') })
    } finally {
      setIsResending(false)
    }
  }

  if (awaitingEmail !== null) {
    return (
      <div className="cm-auth-page">
        <div className="cm-auth-card">
          <div className="cm-auth-brand">
            <img src="/logo backgroud white.png" alt="CopyMonster" className="auth-logo" />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', textAlign: 'center' }}>
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden style={{ margin: '0 auto' }}>
              <rect x="2" y="4" width="20" height="16" rx="2" stroke="currentColor" strokeWidth="1.5" />
              <path d="M3 6l9 7 9-7" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <h1 className="cm-auth-title">Confirm your email</h1>
            <p className="cm-auth-subtitle">
              We sent a confirmation link to <strong>{awaitingEmail}</strong>.
              Open the email and click the link to activate your account.
            </p>
            <p className="cm-auth-hint">Didn&apos;t receive it? Check your spam folder, then resend below.</p>
            <button
              type="button"
              className="cm-auth-button"
              onClick={handleResend}
              disabled={isResending || cooldown > 0}
            >
              {isResending ? 'Sending…' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend confirmation email'}
            </button>
            {resendFeedback !== null && (
              <div className={`cm-auth-alert cm-auth-alert--${resendFeedback.type}`} role="alert">
                {resendFeedback.message}
              </div>
            )}
            <p className="cm-auth-footer">
              Already confirmed? <Link to="/login" className="cm-auth-link">Go to login</Link>
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="cm-auth-page">
      <div className="cm-auth-card">
        <div className="cm-auth-brand">
          <img src="/logo backgroud white.png" alt="CopyMonster" className="auth-logo" />
        </div>

        <div className="cm-auth-header">
          <h1 className="cm-auth-title">Create your account</h1>
          <p className="cm-auth-subtitle">
            Already have an account?{' '}
            <Link to="/login" className="cm-auth-link">Sign in</Link>
          </p>
        </div>

        <form className="cm-auth-form" onSubmit={handleSubmit}>
          {error !== null && (
            <div className="cm-auth-alert cm-auth-alert--error" role="alert">{error}</div>
          )}

          <div className="cm-auth-field">
            <label htmlFor="fullName" className="cm-auth-label">Full name</label>
            <input
              id="fullName" name="fullName" type="text" required
              value={formData.fullName} onChange={handleChange}
              className="cm-auth-input" placeholder="Your full name"
            />
          </div>

          <div className="cm-auth-field">
            <label htmlFor="username" className="cm-auth-label">Username / Workspace URL</label>
            <input
              id="username" name="username" type="text" required autoComplete="username"
              minLength={4} maxLength={30} pattern="[a-z0-9][a-z0-9-]{2,28}[a-z0-9]"
              value={formData.username} onChange={handleChange}
              className="cm-auth-input" placeholder="your-workspace"
              aria-describedby="username-status"
            />
            <span id="username-status" className="cm-auth-hint" aria-live="polite">
              {slugAvailability === 'checking' && 'Checking availability…'}
              {slugAvailability === 'available' && `Available: ${formData.username}.copymonster.co`}
              {slugAvailability === 'taken' && 'This username is already in use.'}
              {slugAvailability === 'invalid' && 'Use 4–30 lowercase letters, numbers, or hyphens; start and end with a letter or number.'}
              {slugAvailability === 'error' && 'Could not verify availability. Please try again.'}
              {slugAvailability === 'idle' && 'Your workspace will be at username.copymonster.co.'}
            </span>
          </div>

          <div className="cm-auth-field">
            <label htmlFor="email" className="cm-auth-label">Email</label>
            <input
              id="email" name="email" type="email" autoComplete="email" required
              value={formData.email} onChange={handleChange}
              className="cm-auth-input" placeholder="you@example.com"
            />
          </div>

          <div className="cm-auth-field">
            <label htmlFor="whatsapp" className="cm-auth-label">WhatsApp (international format)</label>
            <input
              id="whatsapp" name="whatsapp" type="tel" required
              value={formData.whatsapp} onChange={handleChange}
              className="cm-auth-input" placeholder="+1234567890 (country code + number)"
            />
          </div>

          <div className="cm-auth-field">
            <label htmlFor="password" className="cm-auth-label">Password</label>
            <input
              id="password" name="password" type="password" autoComplete="new-password" required
              value={formData.password} onChange={handleChange}
              className="cm-auth-input" placeholder="Minimum 8 characters, with 1 number and 1 letter."
            />
          </div>

          <div className="cm-auth-field">
            <label htmlFor="confirmPassword" className="cm-auth-label">Confirm password</label>
            <input
              id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required
              value={formData.confirmPassword} onChange={handleChange}
              className="cm-auth-input" placeholder="Confirm your password"
            />
          </div>

          <label className="auth-legal-checkbox">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={e => setAcceptedTerms(e.target.checked)}
              required
            />
            <span>
              I agree to the{' '}
              <a href="https://copymonster.co/terms/" target="_blank" rel="noopener noreferrer">Terms of Service</a>,{' '}
              <a href="https://copymonster.co/ai-policy/" target="_blank" rel="noopener noreferrer">AI Policy</a>, and{' '}
              <a href="https://copymonster.co/privacy/" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
            </span>
          </label>

          <button type="submit" disabled={isLoading || slugAvailability !== 'available' || !acceptedTerms} className="cm-auth-button">
            {isLoading ? 'Creating account…' : 'Create account'}
          </button>

          <p className="cm-auth-footer">
            By creating an account, you agree to the Terms of Service, AI Policy, and Privacy Policy.
          </p>
        </form>
      </div>
    </div>
  )
}
