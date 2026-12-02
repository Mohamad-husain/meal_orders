import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  X,
  ShoppingBag,
  ExternalLink,
  AlertCircle,
  RefreshCw
} from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useLanguage } from '../context/LanguageContext.js';

export interface AdminNotification {
  _id: string;
  eventKey: string;
  type: 'NEW_ORDER' | 'ORDER_STATUS_CHANGED' | 'NEW_PLAN';
  orderId?: string;
  orderNumber?: string;
  planId?: string;
  planNumber?: string;
  daysCount?: number;
  pickupDate?: string;
  targetStatus: string;
  total?: number;
  currency?: string;
  eventTime: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

interface NotificationCenterProps {
  className?: string;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({ className = '' }) => {
  const { t, locale, formatCurrency } = useLanguage();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'unread'>('all');
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toastNotification, setToastNotification] = useState<AdminNotification | null>(null);

  const prevUnreadCountRef = useRef<number>(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Format relative time helper
  const formatNotificationTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      if (diffMins < 1) return t('notifications.justNow');
      if (diffMins < 60) {
        return (t('notifications.minutesAgo') || '{{count}}m ago').replace('{{count}}', String(diffMins));
      }
      if (diffHours < 24) {
        return (t('notifications.hoursAgo') || '{{count}}h ago').replace('{{count}}', String(diffHours));
      }
      if (diffDays < 7) {
        return (t('notifications.daysAgo') || '{{count}}d ago').replace('{{count}}', String(diffDays));
      }

      return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
        timeZone: 'Asia/Jerusalem',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        hour12: true
      }).format(date);
    } catch {
      return isoString;
    }
  };

  // Fetch unread count
  const fetchUnreadCount = useCallback(async () => {
    try {
      const data = await apiRequest<{ success: boolean; unreadCount: number }>(
        '/api/admin/notifications/unread-count'
      );
      if (data && typeof data.unreadCount === 'number') {
        const count = data.unreadCount;
        // If unread count increased while window is open, trigger toast
        if (count > prevUnreadCountRef.current && prevUnreadCountRef.current !== 0) {
          // Fetch the latest new notification for the toast banner
          apiRequest<{ success: boolean; notifications: AdminNotification[] }>(
            '/api/admin/notifications?limit=1'
          ).then((res) => {
            if (res.notifications && res.notifications.length > 0) {
              const latest = res.notifications[0];
              if (!latest.isRead) {
                setToastNotification(latest);
                setTimeout(() => {
                  setToastNotification((cur) => (cur?._id === latest._id ? null : cur));
                }, 6000);
              }
            }
          }).catch(() => {});
        }
        prevUnreadCountRef.current = count;
        setUnreadCount(count);
      }
    } catch {
      // Ignore background unread poll failures silently
    }
  }, []);

  // Fetch notifications list for panel
  const fetchNotifications = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiRequest<{
        success: boolean;
        notifications: AdminNotification[];
        unreadCount: number;
      }>(`/api/admin/notifications?status=${activeTab}&limit=30`);

      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch (err: any) {
      console.error('Failed to load notifications:', err);
      setError(err.message || t('notifications.failedToLoad'));
    } finally {
      setLoading(false);
    }
  }, [activeTab, t]);

  // Handle opening panel
  const togglePanel = () => {
    if (!isOpen) {
      setIsOpen(true);
      fetchNotifications();
    } else {
      setIsOpen(false);
    }
  };

  // Close on outside click or Escape key
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        isOpen &&
        panelRef.current &&
        !panelRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Polling unread count every 5 seconds when visible
  useEffect(() => {
    fetchUnreadCount();

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchUnreadCount();
        if (isOpen) {
          fetchNotifications();
        }
      }
    }, 5000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchUnreadCount();
        if (isOpen) {
          fetchNotifications();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchUnreadCount, fetchNotifications, isOpen]);

  // Mark single notification read & navigate to order
  const handleNotificationClick = async (notif: AdminNotification) => {
    try {
      if (!notif.isRead) {
        await apiRequest(`/api/admin/notifications/${notif._id}/read`, {
          method: 'PATCH'
        });
        setNotifications((prev) =>
          prev.map((n) => (n._id === notif._id ? { ...n, isRead: true } : n))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } catch (err) {
      console.error('Failed to mark notification read:', err);
    } finally {
      setIsOpen(false);
      if (notif.type === 'NEW_PLAN') {
        navigate('/orders?type=scheduled');
      } else if (notif.orderNumber) {
        navigate(`/orders/${notif.orderNumber}`);
      }
    }
  };

  // Mark all as read
  const handleMarkAllRead = async () => {
    try {
      const nowIso = new Date().toISOString();
      await apiRequest('/api/admin/notifications/mark-all-read', {
        method: 'POST',
        data: { before: nowIso }
      });
      setNotifications((prev) =>
        prev.map((n) =>
          new Date(n.createdAt) <= new Date(nowIso) ? { ...n, isRead: true } : n
        )
      );
      setUnreadCount(0);
    } catch (err: any) {
      console.error('Failed to mark all notifications read:', err);
      alert(err.message || t('notifications.failedToMarkRead'));
    }
  };

  const badgeText = unreadCount > 99 ? '99+' : unreadCount > 0 ? String(unreadCount) : null;
  const ariaLabel = (t('notifications.bellAria') || 'Notifications, {{count}} unread').replace(
    '{{count}}',
    String(unreadCount)
  );

  return (
    <div className={`notification-center-container ${className}`}>
      {/* Bell Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        className={`notification-bell-btn ${isOpen ? 'active' : ''}`}
        onClick={togglePanel}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
      >
        <Bell size={20} />
        {badgeText && (
          <span className="notification-badge" aria-hidden="true">
            {badgeText}
          </span>
        )}
      </button>

      {/* Floating In-App Toast for new incoming orders / plans portalled to document.body */}
      {toastNotification &&
        createPortal(
          <div className="notification-toast card" role="alert">
            <div className="toast-icon">
              <ShoppingBag size={18} />
            </div>
            <div className="toast-body">
              <span className="toast-title">
                {toastNotification.type === 'NEW_PLAN'
                  ? (t('notifications.newPlanTitle') || 'New weekly plan received')
                  : (t('notifications.newOrderTitle') || 'New order received')}
              </span>
              <span className="toast-message">
                {toastNotification.type === 'NEW_PLAN'
                  ? (t('notifications.toastNewPlan') || 'New weekly plan #{{planNumber}} received!').replace(
                      '{{planNumber}}',
                      toastNotification.planNumber || ''
                    )
                  : (t('notifications.toastNewOrder') || 'New order #{{orderNumber}} received!').replace(
                      '{{orderNumber}}',
                      toastNotification.orderNumber || ''
                    )}
              </span>
            </div>
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => {
                const target = toastNotification;
                setToastNotification(null);
                handleNotificationClick(target);
              }}
            >
              {t('notifications.viewOrder') || 'View'}
            </button>
            <button
              type="button"
              className="toast-close-btn"
              onClick={() => setToastNotification(null)}
              aria-label={t('common.close')}
            >
              <X size={14} />
            </button>
          </div>,
          document.body
        )}

      {/* Slide-out / Dropdown Notification Panel */}
      {isOpen && (
        <div
          ref={panelRef}
          className="notification-panel card"
          role="dialog"
          aria-modal="true"
          aria-label={t('notifications.title') || 'Notifications'}
        >
          {/* Panel Header */}
          <div className="notification-panel-header">
            <div className="panel-title-group">
              <h2 className="panel-title">{t('notifications.title') || 'Notifications'}</h2>
              {unreadCount > 0 && (
                <span className="panel-unread-pill">
                  {(t('notifications.unreadCount') || '{{count}} unread').replace(
                    '{{count}}',
                    String(unreadCount)
                  )}
                </span>
              )}
            </div>

            <div className="panel-header-actions">
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="btn-link mark-all-btn"
                  onClick={handleMarkAllRead}
                  title={t('notifications.markAllRead')}
                >
                  <CheckCheck size={16} />
                  <span>{t('notifications.markAllRead')}</span>
                </button>
              )}
              <button
                type="button"
                className="panel-close-btn"
                onClick={() => setIsOpen(false)}
                aria-label={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="notification-panel-tabs">
            <button
              type="button"
              className={`panel-tab ${activeTab === 'all' ? 'active' : ''}`}
              onClick={() => setActiveTab('all')}
            >
              {t('notifications.tabAll') || 'All'}
            </button>
            <button
              type="button"
              className={`panel-tab ${activeTab === 'unread' ? 'active' : ''}`}
              onClick={() => setActiveTab('unread')}
            >
              {t('notifications.tabUnread') || 'Unread'}
              {unreadCount > 0 && (
                <span className="tab-count-dot">{unreadCount}</span>
              )}
            </button>
          </div>

          {/* Notification List Container */}
          <div className="notification-list-container">
            {loading ? (
              <div className="panel-loading-state">
                <div className="spinner"></div>
                <p>{t('common.loading')}</p>
              </div>
            ) : error ? (
              <div className="panel-error-state">
                <AlertCircle size={22} className="text-danger" />
                <p>{error}</p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={fetchNotifications}
                >
                  <RefreshCw size={14} />
                  <span>{t('notifications.retry')}</span>
                </button>
              </div>
            ) : notifications.length === 0 ? (
              <div className="panel-empty-state">
                <Bell size={32} className="empty-bell-icon" />
                <p>
                  {activeTab === 'unread'
                    ? t('notifications.emptyUnread') || 'No unread notifications'
                    : t('notifications.emptyAll') || 'No notifications yet'}
                </p>
              </div>
            ) : (
              <div className="notification-items-list">
                {notifications.map((notif) => (
                  <button
                    key={notif._id}
                    type="button"
                    className={`notification-item-row ${notif.isRead ? 'read' : 'unread'}`}
                    onClick={() => handleNotificationClick(notif)}
                  >
                    <div className="notif-icon-col">
                      <div className="notif-item-icon">
                        <ShoppingBag size={16} />
                      </div>
                      {!notif.isRead && <span className="unread-dot" aria-hidden="true" />}
                    </div>

                    <div className="notif-content-col">
                      <div className="notif-title-row">
                        <span className="notif-item-title">
                          {notif.type === 'NEW_PLAN'
                            ? (t('notifications.newPlanTitle') || 'New weekly plan received')
                            : (t('notifications.newOrderTitle') || 'New order received')}
                        </span>
                        <span className="notif-item-time">
                          {formatNotificationTime(notif.eventTime || notif.createdAt)}
                        </span>
                      </div>

                      <div className="notif-detail-row">
                        <span className="notif-order-tag">
                          #{notif.type === 'NEW_PLAN' ? notif.planNumber : notif.orderNumber}
                        </span>
                        {notif.daysCount && (
                          <span className="notif-days-tag" style={{ fontSize: '0.8rem', background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: '4px' }}>
                            {notif.daysCount} {t('orders.days')}
                          </span>
                        )}
                        {notif.total && (
                          <span className="notif-order-total">
                            {formatCurrency(notif.total, notif.currency)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="notif-action-col">
                      <ExternalLink size={14} className="hover-arrow" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
