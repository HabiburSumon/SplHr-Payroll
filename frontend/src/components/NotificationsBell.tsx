import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorMessage } from '../api/client';
import type { NotificationRow } from '../api/types';
import { formatDateTime, timeAgo } from '../lib/format';
import {
  CATEGORY_LABELS,
  CATEGORY_TONE,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useUnreadNotifications,
} from '../lib/notifications';
import { Alert, Badge, Loading } from './ui';

export default function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const nav = useNavigate();

  const summary = useUnreadNotifications();
  const list = useNotifications({ unreadOnly, limit: 20, enabled: open });
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();

  const unreadCount = summary.data?.count ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function openItem(n: NotificationRow) {
    if (!n.isRead) markRead.mutate(n.id);
    setOpen(false);
    if (n.link) nav(n.link);
  }

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`notif-bell ${unreadCount > 0 ? 'has-unread' : ''}`}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 01-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="notif-badge mono" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="notif-popover" role="dialog" aria-label="Notifications">
          <div className="notif-head">
            <div>
              <strong>Notifications</strong>
              {unreadCount > 0 && <span className="muted small"> · {unreadCount} unread</span>}
            </div>
            <div className="actions">
              <button
                type="button"
                className={`btn sm ${unreadOnly ? 'primary' : ''}`}
                onClick={() => setUnreadOnly((v) => !v)}
              >
                {unreadOnly ? 'Showing unread' : 'Unread only'}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="btn sm"
                  disabled={markAll.isPending}
                  onClick={() => markAll.mutate()}
                >
                  {markAll.isPending ? 'Clearing…' : 'Mark all read'}
                </button>
              )}
            </div>
          </div>

          <div className="notif-body">
            {list.isLoading ? (
              <div style={{ padding: 24 }}>
                <Loading />
              </div>
            ) : list.isError ? (
              <div style={{ padding: 14 }}>
                <Alert>{errorMessage(list.error)}</Alert>
              </div>
            ) : !list.data?.data.length ? (
              <div className="notif-empty muted small">
                {unreadOnly ? 'No unread notifications.' : 'No notifications yet. Actions affecting you will appear here.'}
              </div>
            ) : (
              <ul className="notif-list">
                {list.data.data.map((n) => (
                  <li key={n.id} className={`notif-item ${n.isRead ? 'read' : 'unread'}`}>
                    <button
                      type="button"
                      className="notif-item-btn"
                      onClick={() => openItem(n)}
                    >
                      <span className={`notif-dot ${n.isRead ? 'read' : ''}`} aria-hidden="true" />
                      <div className="notif-item-content">
                        <div className="notif-item-top">
                          <span className="notif-item-title">{n.title}</span>
                          <Badge tone={CATEGORY_TONE[n.category]}>{CATEGORY_LABELS[n.category]}</Badge>
                        </div>
                        <div className="notif-item-msg">{n.message}</div>
                        <div className="notif-item-meta muted small" title={formatDateTime(n.createdAt)}>
                          <span>{timeAgo(n.createdAt)}</span>
                          {n.actorEmail && <span> · by {n.actorEmail}</span>}
                        </div>
                      </div>
                    </button>
                    {!n.isRead && (
                      <button
                        type="button"
                        className="btn ghost sm notif-mark-btn"
                        aria-label={`Mark "${n.title}" as read`}
                        disabled={markRead.isPending}
                        onClick={() => markRead.mutate(n.id)}
                      >
                        ✓
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
