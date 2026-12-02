import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  X,
  Eye,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  UserX,
  User,
  Mail,
  Phone,
  Calendar,
  AlertTriangle,
  AlertCircle,
  ShoppingBag,
  CheckCircle2,
  Edit2,
  KeyRound,
  EyeOff
} from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useLanguage } from '../context/LanguageContext.js';

interface AdminCustomer {
  _id: string;
  id: string;
  email: string;
  username: string;
  phone: string;
  isActive: boolean;
  ordersCount?: number;
  createdAt: string;
  updatedAt: string;
}

interface UsersResponse {
  success: boolean;
  users: AdminCustomer[];
  total: number;
  page: number;
  totalPages: number;
}

interface LinkedOrder {
  _id: string;
  orderNumber: string;
  total: number;
  currency: string;
  status: 'NEW' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  items: Array<{ name: { en: string; ar?: string }; quantity: number }>;
  createdAt: string;
}

interface UserDetailResponse {
  success: boolean;
  user: AdminCustomer;
  orders: LinkedOrder[];
  ordersTotal: number;
  page: number;
  totalPages: number;
}

export const UsersPage: React.FC = () => {
  const { t, locale, formatCurrency, formatDateTime } = useLanguage();
  const navigate = useNavigate();
  const isRtl = locale === 'ar';

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DISABLED'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);

  const [users, setUsers] = useState<AdminCustomer[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  // User Detail Modal state
  const [selectedUser, setSelectedUser] = useState<AdminCustomer | null>(null);
  const [linkedOrders, setLinkedOrders] = useState<LinkedOrder[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);

  // Confirm Enable/Disable Modal state
  const [confirmUser, setConfirmUser] = useState<AdminCustomer | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Edit User Details Modal state
  const [editingUser, setEditingUser] = useState<AdminCustomer | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Change Password Modal state
  const [passwordUser, setPasswordUser] = useState<AdminCustomer | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (searchTerm.trim()) params.append('search', searchTerm.trim());
      params.append('page', String(page));
      params.append('limit', '10');

      const data = await apiRequest<UsersResponse>(`/api/admin/users?${params.toString()}`);
      setUsers(data.users || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      console.error('Failed to fetch users', err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchTerm, page]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const openUserDetails = async (user: AdminCustomer) => {
    setSelectedUser(user);
    setLinkedOrders([]);
    setOrdersTotal(0);
    setDetailLoading(true);
    try {
      const data = await apiRequest<UserDetailResponse>(`/api/admin/users/${user._id}?limit=50`);
      setSelectedUser(data.user);
      setLinkedOrders(data.orders || []);
      setOrdersTotal(data.ordersTotal || 0);
    } catch (err) {
      console.error('Failed to load user details', err);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleConfirmToggleStatus = async () => {
    if (!confirmUser) return;
    try {
      setUpdatingStatus(true);
      const nextActive = !confirmUser.isActive;
      const res = await apiRequest<{ success: boolean; user: AdminCustomer }>(
        `/api/admin/users/${confirmUser._id}/status`,
        {
          method: 'PATCH',
          data: { isActive: nextActive }
        }
      );

      if (res.success && res.user) {
        setUsers((prev) =>
          prev.map((u) => (u._id === res.user._id ? { ...u, isActive: res.user.isActive } : u))
        );
        if (selectedUser && selectedUser._id === res.user._id) {
          setSelectedUser((prev) => (prev ? { ...prev, isActive: res.user.isActive } : prev));
        }
        setFeedbackMessage(t('users.statusUpdated'));
        setTimeout(() => setFeedbackMessage(null), 4000);
      }
      setConfirmUser(null);
      await fetchUsers();
    } catch (err: any) {
      alert(err.message || t('common.error'));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const openEditModal = (user: AdminCustomer) => {
    setEditingUser(user);
    setEditUsername(user.username || '');
    setEditEmail(user.email || '');
    setEditPhone(user.phone || '');
    setEditError('');
  };

  const closeEditModal = () => {
    if (savingEdit) return;
    setEditingUser(null);
    setEditError('');
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError('');

    const trimmedUsername = editUsername.trim();
    const trimmedEmail = editEmail.trim().toLowerCase();
    const normalizedPhone = editPhone.trim().replace(/[\s\-().]/g, '').replace(/^00/, '+');

    if (trimmedUsername.length < 2 || trimmedUsername.length > 100) {
      setEditError(t('users.usernameMinError'));
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) || trimmedEmail.length > 254) {
      setEditError(t('users.emailInvalidError'));
      return;
    }

    if (!/^[+]?\d{7,15}$/.test(normalizedPhone)) {
      setEditError(t('users.phoneInvalidError'));
      return;
    }

    try {
      setSavingEdit(true);
      const res = await apiRequest<{ success: boolean; user: AdminCustomer }>(
        `/api/admin/users/${editingUser._id}`,
        {
          method: 'PATCH',
          data: {
            username: trimmedUsername,
            email: trimmedEmail,
            phone: normalizedPhone
          }
        }
      );

      if (res.success && res.user) {
        setUsers((prev) =>
          prev.map((u) => (u._id === res.user._id ? { ...u, ...res.user } : u))
        );
        if (selectedUser && selectedUser._id === res.user._id) {
          setSelectedUser((prev) => (prev ? { ...prev, ...res.user } : prev));
        }
        setEditingUser(null);
        setFeedbackMessage(t('users.profileUpdated'));
        setTimeout(() => setFeedbackMessage(null), 5000);
        await fetchUsers();
      }
    } catch (err: any) {
      setEditError(err.message || t('common.error'));
    } finally {
      setSavingEdit(false);
    }
  };

  const openPasswordModal = (user: AdminCustomer) => {
    setPasswordUser(user);
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setPasswordError('');
  };

  const closePasswordModal = () => {
    if (savingPassword) return;
    setPasswordUser(null);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordUser) return;
    setPasswordError('');

    if (newPassword.length < 6 || newPassword.length > 128) {
      setPasswordError(t('users.passwordMinError'));
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError(t('users.passwordMismatchError'));
      return;
    }

    try {
      setSavingPassword(true);
      const res = await apiRequest<{ success: boolean; user: AdminCustomer }>(
        `/api/admin/users/${passwordUser._id}/password`,
        {
          method: 'PATCH',
          data: {
            password: newPassword,
            confirmPassword
          }
        }
      );

      if (res.success) {
        setPasswordUser(null);
        setNewPassword('');
        setConfirmPassword('');
        setFeedbackMessage(t('users.passwordUpdated'));
        setTimeout(() => setFeedbackMessage(null), 5000);
      }
    } catch (err: any) {
      setPasswordError(err.message || t('common.error'));
    } finally {
      setSavingPassword(false);
    }
  };

  const getOrderStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'NEW':
        return 'badge-status-new';
      case 'PREPARING':
        return 'badge-status-preparing';
      case 'READY':
        return 'badge-status-ready';
      case 'COMPLETED':
        return 'badge-status-completed';
      case 'CANCELLED':
        return 'badge-status-cancelled';
      default:
        return 'badge-status-default';
    }
  };

  const statusTabs: Array<{ key: 'ALL' | 'ACTIVE' | 'DISABLED'; label: string }> = [
    { key: 'ALL', label: t('users.filterAll') },
    { key: 'ACTIVE', label: t('users.filterActive') },
    { key: 'DISABLED', label: t('users.filterDisabled') }
  ];

  return (
    <div className="orders-page">
      <div className="page-header">
        <div className="page-header-text">
          <h1 className="page-title">{t('users.title')}</h1>
          <p className="page-subtitle">{t('users.subtitle')}</p>
        </div>
      </div>

      {feedbackMessage && (
        <div className="alert-banner alert-success" role="status">
          <CheckCircle2 size={18} />
          <span>{feedbackMessage}</span>
        </div>
      )}

      {/* Status Filter Tabs */}
      <div className="status-tabs-container">
        <div className="status-tabs" role="tablist">
          {statusTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              className={`status-tab ${statusFilter === tab.key ? 'active' : ''}`}
              onClick={() => {
                setStatusFilter(tab.key);
                setPage(1);
              }}
            >
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Search Bar */}
      <div className="orders-filter-bar">
        <div className="search-input-wrapper">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder={t('users.searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
          />
          {searchTerm && (
            <button
              type="button"
              className="clear-search-btn"
              onClick={() => {
                setSearchTerm('');
                setPage(1);
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {(searchTerm || statusFilter !== 'ALL') && (
          <button
            type="button"
            className="btn btn-outline btn-sm clear-btn"
            onClick={() => {
              setSearchTerm('');
              setStatusFilter('ALL');
              setPage(1);
            }}
          >
            {t('users.clearFilter')}
          </button>
        )}
      </div>

      {loading ? (
        <div className="card loading-card">
          <div className="spinner"></div>
          <p>{t('common.loading')}</p>
        </div>
      ) : users.length === 0 ? (
        <div className="card empty-card">
          <p className="empty-title">{t('users.empty')}</p>
          {(searchTerm || statusFilter !== 'ALL') && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('ALL');
                setPage(1);
              }}
            >
              {t('users.clearFilter')}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="card table-card desktop-table-view">
            <table className="dashboard-table">
              <thead>
                <tr>
                  <th>{t('users.username')}</th>
                  <th>{t('users.email')}</th>
                  <th>{t('users.phone')}</th>
                  <th>{t('users.registeredAt')}</th>
                  <th>{t('users.ordersCount')}</th>
                  <th>{t('users.status')}</th>
                  <th style={{ textAlign: isRtl ? 'left' : 'right' }}>{t('users.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user._id} className="order-row">
                    <td>
                      <strong>{user.username}</strong>
                    </td>
                    <td>
                      <span dir="ltr">{user.email}</span>
                    </td>
                    <td>
                      <span dir="ltr" className="font-mono">{user.phone}</span>
                    </td>
                    <td>
                      <span className="order-date-cell">{formatDateTime(user.createdAt)}</span>
                    </td>
                    <td>
                      <span>{user.ordersCount ?? 0}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          user.isActive ? 'badge-status-completed' : 'badge-status-cancelled'
                        }`}
                      >
                        {user.isActive ? t('users.active') : t('users.disabled')}
                      </span>
                    </td>
                    <td style={{ textAlign: isRtl ? 'left' : 'right' }}>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openUserDetails(user)}
                        >
                          <Eye size={16} />
                          <span>{t('users.viewDetails')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditModal(user)}
                        >
                          <Edit2 size={15} />
                          <span>{t('users.editDetails')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => openPasswordModal(user)}
                        >
                          <KeyRound size={15} />
                          <span>{t('users.changePassword')}</span>
                        </button>
                        {user.isActive ? (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            onClick={() => setConfirmUser(user)}
                          >
                            <UserX size={16} />
                            <span>{t('users.disable')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => setConfirmUser(user)}
                          >
                            <UserCheck size={16} />
                            <span>{t('users.enable')}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="mobile-orders-list">
            {users.map((user) => (
              <div key={user._id} className="mobile-order-card card">
                <div className="mobile-card-header">
                  <strong>{user.username}</strong>
                  <span
                    className={`badge ${
                      user.isActive ? 'badge-status-completed' : 'badge-status-cancelled'
                    }`}
                  >
                    {user.isActive ? t('users.active') : t('users.disabled')}
                  </span>
                </div>
                <div className="mobile-card-customer">
                  <div className="info-item" dir="ltr">
                    <Mail size={15} className="text-muted" />
                    <span>{user.email}</span>
                  </div>
                  <div className="info-item" dir="ltr">
                    <Phone size={15} className="text-muted" />
                    <span>{user.phone}</span>
                  </div>
                  <div className="info-item">
                    <Calendar size={15} className="text-muted" />
                    <span>{formatDateTime(user.createdAt)}</span>
                  </div>
                </div>
                <div className="mobile-card-footer">
                  <span className="mobile-time">
                    {t('users.ordersCount')}: <strong>{user.ordersCount ?? 0}</strong>
                  </span>
                  <div className="mobile-card-actions" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openUserDetails(user)}
                    >
                      <Eye size={16} />
                      <span>{t('users.viewDetails')}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEditModal(user)}
                    >
                      <Edit2 size={15} />
                      <span>{t('users.editDetails')}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => openPasswordModal(user)}
                    >
                      <KeyRound size={15} />
                      <span>{t('users.changePassword')}</span>
                    </button>
                    {user.isActive ? (
                      <button
                        type="button"
                        className="btn btn-outline-danger btn-sm"
                        onClick={() => setConfirmUser(user)}
                      >
                        <span>{t('users.disable')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        onClick={() => setConfirmUser(user)}
                      >
                        <span>{t('users.enable')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          <div className="pagination-bar">
            <span className="pagination-info">
              {t('orders.page')} <strong>{page}</strong> {t('orders.of')} <strong>{totalPages}</strong> ({total} {t('users.usersUnit')})
            </span>
            <div className="pagination-buttons">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
              >
                {isRtl ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                <span>{t('orders.previous')}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
              >
                <span>{t('orders.next')}</span>
                {isRtl ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>
          </div>
        </>
      )}

      {/* User Details & Linked Orders Modal */}
      {selectedUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-box modal-box-wide" style={{ maxWidth: '760px', width: '94%' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <User size={22} className="text-primary" />
                <h2 className="modal-title">{t('users.detailsTitle')}</h2>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={() => setSelectedUser(null)}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-order-summary" style={{ gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '1.05rem' }}>{selectedUser.username}</strong>
                <span
                  className={`badge ${
                    selectedUser.isActive ? 'badge-status-completed' : 'badge-status-cancelled'
                  }`}
                >
                  {selectedUser.isActive ? t('users.active') : t('users.disabled')}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.88rem' }}>
                <span dir="ltr">
                  <Mail size={14} style={{ verticalAlign: 'middle', marginInlineEnd: '4px' }} />
                  {selectedUser.email}
                </span>
                <span dir="ltr">
                  <Phone size={14} style={{ verticalAlign: 'middle', marginInlineEnd: '4px' }} />
                  {selectedUser.phone}
                </span>
                <span>
                  <Calendar size={14} style={{ verticalAlign: 'middle', marginInlineEnd: '4px' }} />
                  {formatDateTime(selectedUser.createdAt)}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
              <h3 style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ShoppingBag size={18} />
                <span>
                  {t('users.linkedOrdersTitle')} ({ordersTotal})
                </span>
              </h3>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openEditModal(selectedUser)}
                >
                  <Edit2 size={15} />
                  <span>{t('users.editDetails')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => openPasswordModal(selectedUser)}
                >
                  <KeyRound size={15} />
                  <span>{t('users.changePassword')}</span>
                </button>
                {selectedUser.isActive ? (
                  <button
                    type="button"
                    className="btn btn-outline-danger btn-sm"
                    onClick={() => setConfirmUser(selectedUser)}
                  >
                    <UserX size={15} />
                    <span>{t('users.disable')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    onClick={() => setConfirmUser(selectedUser)}
                  >
                    <UserCheck size={15} />
                    <span>{t('users.enable')}</span>
                  </button>
                )}
              </div>
            </div>

            <div style={{ maxHeight: '45vh', overflowY: 'auto' }}>
              {detailLoading ? (
                <div style={{ textAlign: 'center', padding: '24px' }}>
                  <div className="spinner"></div>
                  <p>{t('common.loading')}</p>
                </div>
              ) : linkedOrders.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', padding: '16px 0', textAlign: 'center' }}>
                  {t('users.noLinkedOrders')}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {linkedOrders.map((ord) => (
                    <div
                      key={ord._id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        padding: '10px 12px',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-main)'
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="order-number-tag">{ord.orderNumber}</span>
                          <span className={`badge ${getOrderStatusBadgeClass(ord.status)}`}>
                            {t(`status.${ord.status}` as any)}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                          {formatDateTime(ord.createdAt)} •{' '}
                          {ord.items
                            .map(
                              (i) =>
                                `${i.quantity}× ${locale === 'ar' && i.name?.ar ? i.name.ar : i.name?.en}`
                            )
                            .join(', ')}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <strong>{formatCurrency(ord.total, ord.currency)}</strong>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setSelectedUser(null);
                            navigate(`/orders/${ord.orderNumber}`);
                          }}
                        >
                          {t('orders.viewDetails')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-actions" style={{ marginTop: '16px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedUser(null)}
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer Details Modal */}
      {editingUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" style={{ zIndex: 250 }}>
          <div className="modal-box">
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit2 size={20} className="text-primary" />
                <h2 className="modal-title">{t('users.editModalTitle')}</h2>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={closeEditModal}
                disabled={savingEdit}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>

            {editError && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={18} />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSaveUserEdit} className="modal-form">
              <div className="form-group">
                <label htmlFor="edit-customer-username">{t('users.username')} *</label>
                <input
                  id="edit-customer-username"
                  type="text"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  disabled={savingEdit}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="edit-customer-email">{t('users.email')} *</label>
                <input
                  id="edit-customer-email"
                  type="email"
                  dir="ltr"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  disabled={savingEdit}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="edit-customer-phone">{t('users.phone')} *</label>
                <input
                  id="edit-customer-phone"
                  type="text"
                  dir="ltr"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  disabled={savingEdit}
                  required
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={closeEditModal}
                  disabled={savingEdit}
                >
                  {t('users.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingEdit}
                >
                  {savingEdit ? t('users.saving') : t('users.saveChanges')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Customer Password Modal */}
      {passwordUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" style={{ zIndex: 250 }}>
          <div className="modal-box">
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <KeyRound size={20} className="text-primary" />
                <h2 className="modal-title">{t('users.changePasswordTitle')}</h2>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={closePasswordModal}
                disabled={savingPassword}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>

            <p className="modal-message" style={{ marginBottom: '12px' }}>
              {t('users.changePasswordHint').replace('{{name}}', passwordUser.username)}
            </p>

            {passwordError && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={18} />
                <span>{passwordError}</span>
              </div>
            )}

            <form onSubmit={handleSavePassword} className="modal-form">
              <div className="form-group">
                <label htmlFor="customer-new-password">{t('users.newPassword')} *</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    id="customer-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t('users.passwordPlaceholder')}
                    disabled={savingPassword}
                    autoComplete="new-password"
                    required
                    style={{ width: '100%', paddingInlineEnd: '40px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? t('users.hidePassword') : t('users.showPassword')}
                    style={{
                      position: 'absolute',
                      insetInlineEnd: '10px',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="customer-confirm-password">{t('users.confirmPassword')} *</label>
                <input
                  id="customer-confirm-password"
                  type={showNewPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t('users.passwordPlaceholder')}
                  disabled={savingPassword}
                  autoComplete="new-password"
                  required
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={closePasswordModal}
                  disabled={savingPassword}
                >
                  {t('users.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingPassword}
                >
                  {savingPassword ? t('users.saving') : t('users.changePassword')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enable / Disable Confirmation Modal */}
      {confirmUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" style={{ zIndex: 250 }}>
          <div className="modal-box">
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <div className="modal-icon warning-icon">
                  <AlertTriangle size={24} />
                </div>
                <h2 className="modal-title">
                  {confirmUser.isActive
                    ? t('users.confirmDisableTitle')
                    : t('users.confirmEnableTitle')}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={() => setConfirmUser(null)}
                disabled={updatingStatus}
              >
                <X size={20} />
              </button>
            </div>

            <p className="modal-message">
              {(confirmUser.isActive
                ? t('users.confirmDisableMessage')
                : t('users.confirmEnableMessage')
              ).replace('{{name}}', confirmUser.username)}
            </p>

            <div className="modal-order-summary">
              <span>{t('users.username')}: <strong>{confirmUser.username}</strong></span>
              <span>{t('users.email')}: <strong dir="ltr">{confirmUser.email}</strong></span>
              <span>{t('users.phone')}: <strong dir="ltr">{confirmUser.phone}</strong></span>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmUser(null)}
                disabled={updatingStatus}
              >
                {t('users.cancel')}
              </button>
              <button
                type="button"
                className={`btn ${confirmUser.isActive ? 'btn-danger' : 'btn-success'}`}
                onClick={handleConfirmToggleStatus}
                disabled={updatingStatus}
              >
                {updatingStatus ? t('common.loading') : t('users.confirmAction')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
