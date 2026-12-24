
import { FormEvent, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { errorCode, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/ui';

export default function Login() {
  const { status, user, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === 'authenticated' && user) {
    return (
      <Navigate
        to={user.mustChangePassword ? '/change-password' : '/'}
        replace
      />
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const me = await login(email, password);

      nav(
        me.mustChangePassword
          ? '/change-password'
          : (loc.state?.from ?? '/'),
        { replace: true },
      );
    } catch (err) {
      setError(
        errorCode(err) === 'ACCOUNT_LOCKED'
          ? errorMessage(err)
          : errorMessage(err, 'Sign-in failed. Check your email and password.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-layout">

        {/* Left: Company Branding */}
        <section className="login-brand">

          <div className="login-badge">
            HR &amp; Payroll Management System
          </div>

          <div className="login-logo">
            <img
              src="/images/spl_image.jpg"
              alt="Smart Properties Limited"
            />
          </div>

          <h1>Smart Properties Limited</h1>

          <p>
            Manage your workforce with a smarter, more efficient
            HR and Payroll management platform.
          </p>

        </section>

        {/* Right: Login Form */}
        <section className="login-form-section">

          <div className="login-panel">

            <div className="login-heading">
              <h2>Welcome Back</h2>
              <p>
                Sign in to access your HR &amp; Payroll dashboard.
              </p>
            </div>

            {error && (
              <div className="login-error">
                <Alert>{error}</Alert>
              </div>
            )}

            <form onSubmit={submit} className="login-form">

              <div className="login-field">
                <label htmlFor="email">Work Email</label>
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                  placeholder="Enter your work email"
                />
              </div>

              <div className="login-field">
                <label htmlFor="password">Password</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="Enter your password"
                    style={{ width: '100%', paddingRight: 42 }}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    style={{
                      position: 'absolute',
                      right: 8,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'transparent',
                      border: 'none',
                      padding: 6,
                      cursor: 'pointer',
                      color: 'var(--muted, #64748b)',
                      borderRadius: 6,
                    }}
                  >
                    {showPassword ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <button
                className="login-submit"
                type="submit"
                disabled={busy || !email || !password}
              >
                {busy ? 'Signing in...' : 'Sign in'}
              </button>

            </form>

            <div className="login-footer">
              <p>Smart Properties Limited</p>
              <span>HR &amp; Payroll Management System</span>
            </div>

          </div>

        </section>
      </div>
    </div>
  );
}
