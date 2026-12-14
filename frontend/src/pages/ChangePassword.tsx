import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/ui';

const RULES = ['At least 10 characters', 'Upper and lower case letters', 'A number and a symbol', 'Not your email name'];

export default function ChangePassword() {
  const { user, completePasswordChange, logout } = useAuth();
  const nav = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== next;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post<{ accessToken: string }>('/auth/change-password', { currentPassword: current, newPassword: next });
      await completePasswordChange(data.accessToken);
      nav('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="card login-card grid" onSubmit={submit}>
        <div>
          <h1>{user?.mustChangePassword ? 'Set a new password' : 'Change password'}</h1>
          {user?.mustChangePassword && (
            <p className="muted" style={{ margin: '6px 0 0' }}>
              You are using a temporary password. Choose your own to continue.
            </p>
          )}
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="field">
          <label htmlFor="cur">Current password</label>
          <input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="new">New password</label>
          <input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
          <span className="hint">{RULES.join(' · ')}</span>
        </div>
        <div className="field">
          <label htmlFor="conf">Confirm new password</label>
          <input id="conf" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={mismatch} required />
          {mismatch && <span className="err">Passwords do not match</span>}
        </div>
        <button className="btn primary" type="submit" disabled={busy || !current || !next || next !== confirm} style={{ justifyContent: 'center' }}>
          {busy ? 'Saving…' : 'Save password'}
        </button>
        <button className="btn ghost" type="button" onClick={() => logout()}>
          Sign out
        </button>
      </form>
    </div>
  );
}
