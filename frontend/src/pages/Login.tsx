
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
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Enter your password"
                />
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
