import { FormEvent, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import type { NotificationCategory } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { initials, label } from '../lib/format';
import { useUnreadNotifications } from '../lib/notifications';
import NotificationsBell from './NotificationsBell';

const Icon = ({ d }: { d: string }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  people: 'M16 20v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 10a4 4 0 100-8 4 4 0 000 8zM22 20v-2a4 4 0 00-3-3.9M16 2.1a4 4 0 010 7.8',
  org: 'M12 3v6M5 21v-6h14v6M12 9H5v6M12 9h7v6',
  badge: 'M4 7h16v13H4zM9 7V4h6v3M4 13h16',
  user: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  hire: 'M16 11a4 4 0 10-8 0M12 15c-4 0-7 2-7 5h14c0-3-3-5-7-5zM19 4v6M16 7h6',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z',
  route: 'M3 17l6-6 4 4 8-8M17 7h4v4',
  labour: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2M9 12h6M9 16h4',
  probation: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z',
  book: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19a2 2 0 012-2h13',
  payroll: 'M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6',
  exit: 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9',
  building: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h6',
};

export default function Layout() {
  const { user, can, logout } = useAuth();
  const nav = useNavigate();
  const unread = useUnreadNotifications();
  const [collapsed, setCollapsed] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const byCategory = unread.data?.byCategory ?? {};
  const countFor = (cat?: NotificationCategory | NotificationCategory[]) => {
    if (!cat) return 0;
    return Array.isArray(cat) ? cat.reduce((s, c) => s + (byCategory[c] ?? 0), 0) : (byCategory[cat] ?? 0);
  };

  useEffect(() => {
    if (!profileOpen) return;
    const onDown = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setProfileOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [profileOpen]);

  function onGlobalSearch(e: FormEvent) {
    e.preventDefault();
    const q = searchText.trim();
    if (!q) return;
    const lower = q.toLowerCase();
    if (lower.includes('dep')) nav('/departments');
    else if (lower.includes('mov') || lower.includes('conv')) nav('/movements');
    else if (lower.includes('pay') || lower.includes('sal') || lower.includes('slip')) nav('/payroll');
    else if (lower.includes('rep')) nav('/payroll/reports');
    else if (lower.includes('leave')) nav('/leave');
    else if (lower.includes('att')) nav('/attendance');
    else if (lower.includes('train')) nav('/training');
    else if (lower.includes('prob')) nav('/probation');
    else if (lower.includes('rec')) nav('/recruitment');
    else if (can('employee:read') && user?.scope !== 'own') nav(`/employees?search=${encodeURIComponent(q)}`);
    else nav('/attendance');
  }

  const link = (
    to: string,
    text: string,
    icon: keyof typeof ICONS,
    show = true,
    cat?: NotificationCategory | NotificationCategory[],
  ) => {
    const n = countFor(cat);
    return (
      show && (
        <NavLink to={to} end={to === '/'}>
          <Icon d={ICONS[icon]} />
          <span className="nav-label">{text}</span>
          {n > 0 && (
            <span className="nav-badge mono" title={`${n} unread notification${n === 1 ? '' : 's'}`}>
              {n > 99 ? '99+' : n}
            </span>
          )}
        </NavLink>
      )
    );
  };

  const roleText = user?.roles.join(', ') || 'User';

  return (
    <div className={`shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="hamburger-btn"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((v) => !v)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <NavLink to="/" className="topbar-brand" title="Smart Properties Limited">
            <span className="topbar-logo" aria-hidden="true">
              <img src="/images/spl_image.jpg" alt="" />
            </span>
            <span className="topbar-brand-copy">
              <span className="topbar-org">Smart Properties HR &amp; Payroll</span>
              <span className="topbar-sub">Smart Properties Limited</span>
            </span>
          </NavLink>
        </div>

        <form className="topbar-search" onSubmit={onGlobalSearch} role="search">
          <svg className="topbar-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search employees, departments, or payroll..."
            aria-label="Search employees, departments, or payroll"
          />
        </form>

        <div className="topbar-actions">
          <NotificationsBell />
          <div className="user-menu-wrap" ref={profileRef}>
            <button
              type="button"
              className="user-menu-btn"
              onClick={() => setProfileOpen((v) => !v)}
              aria-expanded={profileOpen}
              aria-haspopup="menu"
            >
              <span className="user-avatar" aria-hidden="true">
                {user?.photoUrl ? <img src={user.photoUrl} alt="" /> : initials(user?.email ?? 'Admin')}
              </span>
              <span className="user-menu-copy">
                <span className="user-menu-role">{roleText}</span>
                <span className="user-menu-scope">{label(user?.scope)}</span>
              </span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>

            {profileOpen && (
              <div className="user-menu-popover" role="menu">
                <div className="user-menu-head">
                  <strong>{user?.email}</strong>
                  <span className="muted small">{roleText}</span>
                </div>
                {!user?.roles.includes('Super Admin') && user?.employeeId && (
                  <NavLink to={`/employees/${user.employeeId}`} className="user-menu-item" onClick={() => setProfileOpen(false)}>
                    My Profile
                  </NavLink>
                )}
                {can('role:read') && (
                  <NavLink to="/roles" className="user-menu-item" onClick={() => setProfileOpen(false)}>
                    Settings &amp; Roles
                  </NavLink>
                )}
                <button
                  type="button"
                  className="user-menu-item danger"
                  onClick={() => {
                    setProfileOpen(false);
                    logout();
                  }}
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="shell-body">
        <aside className="sidebar" aria-label="Sidebar navigation">
          <div className="brand">
            <span className="brand-mark brand-logo">
              <img src="/images/spl_image.jpg" alt="Smart Properties Limited" />
            </span>
            <span className="brand-text">
              <span>Smart Properties</span>
              <span className="brand-sub">HR &amp; Payroll</span>
            </span>
          </div>
          <nav className="nav" aria-label="Main">
            {link('/', 'Dashboard', 'home', true, 'account')}
            {!user?.roles.includes('Super Admin') &&
              user?.employeeId &&
              link(`/employees/${user.employeeId}`, 'My Profile', 'user', can('employee:read'), user.scope === 'own' ? 'employee' : undefined)}
            {user?.scope !== 'own' && link('/employees', 'Employees', 'people', can('employee:read'), 'employee')}
            {link('/departments', 'Departments', 'org', can('department:read'), 'department')}
            {link('/designations', 'Designations', 'badge', can('designation:read'))}
            {link('/recruitment', 'Recruitment', 'hire', can('recruitment:read'), 'recruitment')}
            {link('/probation', 'Probation', 'probation', can('probation:read'), 'probation')}
            {link('/training', 'Training', 'book', can('training:read'), 'training')}
            {link('/attendance', 'Attendance', 'clock', can('attendance:read'), 'attendance')}
            {link('/leave', 'Leave', 'calendar', can('leave:read') || can('leave:approve'), 'leave')}
            {link('/movements', 'Movement & Conveyance', 'route', can('movement:read'))}
            {link('/daily-labour', 'Daily Labour Status', 'labour', can('labour:read'))}
            {link('/payroll', 'Payroll', 'payroll', can('payroll:read'), 'payroll')}
            {link('/separations', can('separation:read') ? 'Resignation & Separation' : 'My Resignation', 'exit', can('separation:read') || can('separation:submit'), 'separation')}
            {link('/organisation', 'Organisation & KPIs', 'building', can('org:read'))}
            {link('/users', 'Users', 'user', can('user:read'))}
            {link('/roles', 'Settings & Roles', 'shield', can('role:read'))}
          </nav>
          <div className="sidebar-foot">
            <div className="who">{user?.email}</div>
            <div className="muted small">{roleText}</div>
          </div>
        </aside>

        <main className="main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
