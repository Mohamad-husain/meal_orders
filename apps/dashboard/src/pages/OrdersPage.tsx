import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Eye,
  Search,
  Radio,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  X,
  AlertTriangle,
  User,
  Phone,
  Calendar,
  FileSpreadsheet,
  Download,
  AlertCircle
} from 'lucide-react';
import { apiRequest, downloadAdminFile } from '../api/client.js';
import { useLanguage } from '../context/LanguageContext.js';

interface OrderSummary {
  _id: string;
  orderNumber: string;
  customer: { name: string; phone: string };
  items: Array<{ name: { en: string; ar?: string }; quantity: number }>;
  total: number;
  currency: string;
  status: 'NEW' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  isScheduled?: boolean;
  planNumber?: string;
  planId?: string;
  pickupDate?: string;
  createdAt: string;
}

interface OrdersResponse {
  success: boolean;
  orders: OrderSummary[];
  total: number;
  page: number;
  totalPages: number;
}

interface WeeklyPlanSummary {
  _id: string;
  planNumber: string;
  customer: { name: string; phone: string };
  startDate: string;
  endDate: string;
  days: Array<{
    pickupDate: string;
    orderId: string;
    orderNumber: string;
    dayTotal: number;
    dayTotalInCents: number;
    itemCount: number;
    status: 'NEW' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  }>;
  total: number;
  currency: string;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
}

export const OrdersPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t, locale, formatCurrency, formatDateTime } = useLanguage();
  const isRtl = locale === 'ar';

  const initialStatus = searchParams.get('status') || 'ALL';
  const initialType = searchParams.get('type') || 'ALL';
  const initialPickup = searchParams.get('pickupDateFilter') || 'ALL';

  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [typeFilter, setTypeFilter] = useState<string>(initialType);
  const [pickupFilter, setPickupFilter] = useState<string>(initialPickup);
  const [searchTerm, setSearchTerm] = useState<string>(searchParams.get('search') || '');
  const [startDate, setStartDate] = useState<string>(searchParams.get('startDate') || '');
  const [endDate, setEndDate] = useState<string>(searchParams.get('endDate') || '');
  const [page, setPage] = useState<number>(parseInt(searchParams.get('page') || '1', 10) || 1);

  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Weekly plans modal state
  const [showPlansModal, setShowPlansModal] = useState<boolean>(false);
  const [plans, setPlans] = useState<WeeklyPlanSummary[]>([]);
  const [plansLoading, setPlansLoading] = useState<boolean>(false);
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(null);

  // Cancellation modal state
  const [cancellingOrder, setCancellingOrder] = useState<OrderSummary | null>(null);
  const [cancelLoading, setCancelLoading] = useState<boolean>(false);
  const [conflictError, setConflictError] = useState<string | null>(null);

  // Excel export modal state
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [exportPeriod, setExportPeriod] = useState<'today' | 'last7days' | 'last30days' | 'custom'>('today');
  const [exportStartDate, setExportStartDate] = useState<string>('');
  const [exportEndDate, setExportEndDate] = useState<string>('');
  const [applyExportFilters, setApplyExportFilters] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [appTimezone, setAppTimezone] = useState<string>('Asia/Jerusalem');

  const intervalRef = useRef<any>(null);

  useEffect(() => {
    apiRequest<{ timezone?: string }>('/api/health')
      .then((res) => {
        if (res?.timezone) setAppTimezone(res.timezone);
      })
      .catch(() => {});
  }, []);

  // Sync state from URL params if they change externally
  useEffect(() => {
    const qStatus = searchParams.get('status') || 'ALL';
    if (qStatus !== statusFilter) setStatusFilter(qStatus);
    const qType = searchParams.get('type') || 'ALL';
    if (qType !== typeFilter) setTypeFilter(qType);
  }, [searchParams]);

  const fetchOrders = useCallback(async (showLoading: boolean = false) => {
    if (showLoading) setLoading(true);
    setRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter && statusFilter !== 'ALL') params.append('status', statusFilter);
      if (typeFilter && typeFilter !== 'ALL') params.append('type', typeFilter.toLowerCase());
      if (pickupFilter && pickupFilter !== 'ALL') params.append('pickupDateFilter', pickupFilter.toLowerCase());
      if (searchTerm.trim()) params.append('search', searchTerm.trim());
      if (startDate) params.append('startDate', startDate);
      if (endDate) params.append('endDate', endDate);
      params.append('page', page.toString());
      params.append('limit', '10');

      const data = await apiRequest<OrdersResponse>(`/api/admin/orders?${params.toString()}`);
      setOrders(data.orders || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      console.error('Failed to fetch orders', err);
    } finally {
      if (showLoading) setLoading(false);
      setRefreshing(false);
    }
  }, [statusFilter, typeFilter, pickupFilter, searchTerm, startDate, endDate, page]);

  const fetchWeeklyPlans = async () => {
    try {
      setPlansLoading(true);
      const res = await apiRequest<{ success: boolean; plans: WeeklyPlanSummary[] }>('/api/admin/plans?limit=50');
      setPlans(res.plans || []);
    } catch (err) {
      console.error('Failed to fetch weekly plans', err);
    } finally {
      setPlansLoading(false);
    }
  };

  const updateUrlParams = (
    newStatus: string,
    newType: string,
    newPickup: string,
    newSearch: string,
    newStart: string,
    newEnd: string,
    newPage: number
  ) => {
    const nextParams = new URLSearchParams();
    if (newStatus && newStatus !== 'ALL') nextParams.set('status', newStatus);
    if (newType && newType !== 'ALL') nextParams.set('type', newType);
    if (newPickup && newPickup !== 'ALL') nextParams.set('pickupDateFilter', newPickup);
    if (newSearch.trim()) nextParams.set('search', newSearch.trim());
    if (newStart) nextParams.set('startDate', newStart);
    if (newEnd) nextParams.set('endDate', newEnd);
    if (newPage > 1) nextParams.set('page', newPage.toString());
    setSearchParams(nextParams, { replace: true });
  };

  const handleStatusChange = (status: string) => {
    setStatusFilter(status);
    setPage(1);
    updateUrlParams(status, typeFilter, pickupFilter, searchTerm, startDate, endDate, 1);
  };

  const handleTypeChange = (type: string) => {
    setTypeFilter(type);
    setPage(1);
    updateUrlParams(statusFilter, type, pickupFilter, searchTerm, startDate, endDate, 1);
  };

  const handlePickupChange = (pickup: string) => {
    setPickupFilter(pickup);
    setPage(1);
    updateUrlParams(statusFilter, typeFilter, pickup, searchTerm, startDate, endDate, 1);
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchTerm(val);
    setPage(1);
    updateUrlParams(statusFilter, typeFilter, pickupFilter, val, startDate, endDate, 1);
  };

  const handleClearFilters = () => {
    setSearchTerm('');
    setStartDate('');
    setEndDate('');
    setTypeFilter('ALL');
    setPickupFilter('ALL');
    setPage(1);
    updateUrlParams(statusFilter, 'ALL', 'ALL', '', '', '', 1);
  };

  useEffect(() => {
    fetchOrders(true);

    intervalRef.current = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchOrders(false);
      }
    }, 5000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchOrders]);

  const handleConfirmCancel = async () => {
    if (!cancellingOrder) return;
    try {
      setCancelLoading(true);
      setConflictError(null);
      await apiRequest(`/api/admin/orders/${cancellingOrder._id}/status`, {
        method: 'PATCH',
        data: {
          status: 'CANCELLED',
          expectedStatus: cancellingOrder.status
        }
      });
      setCancellingOrder(null);
      await fetchOrders(false);
    } catch (err: any) {
      if (err.code === 'ORDER_STATUS_CONFLICT') {
        setConflictError(t('orders.conflictError'));
        await fetchOrders(false);
      } else {
        alert(err.message || 'Failed to cancel order');
      }
    } finally {
      setCancelLoading(false);
    }
  };

  const handleCancelDayOrder = async (orderId: string, currentStatus: string) => {
    if (!confirm(t('orderDetail.cancelConfirm'))) return;
    try {
      await apiRequest(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        data: {
          status: 'CANCELLED',
          expectedStatus: currentStatus
        }
      });
      await fetchWeeklyPlans();
      await fetchOrders(false);
    } catch (err: any) {
      alert(err.message || 'Failed to cancel day order');
    }
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'NEW':
        return 'badge-status-new pulse-tag';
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

  const statusFilters = [
    { key: 'ALL', label: t('orders.filterAll') },
    { key: 'NEW', label: t('orders.filterNew') },
    { key: 'PREPARING', label: t('orders.filterPreparing') },
    { key: 'READY', label: t('orders.filterReady') },
    { key: 'COMPLETED', label: t('orders.filterCompleted') },
    { key: 'CANCELLED', label: t('orders.filterCancelled') }
  ];

  return (
    <div className="orders-page">
      {/* Header */}
      <div className="page-header">
        <div className="page-header-text">
          <h1 className="page-title">{t('orders.title')}</h1>
          <div className="live-status-indicator">
            <Radio size={14} className="pulse-icon text-success" />
            <span>{t('orders.liveActive')}</span>
          </div>
        </div>

        <div className="header-actions-group" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => {
              setExportError(null);
              setShowExportModal(true);
            }}
            title={t('orders.exportBtn')}
          >
            <FileSpreadsheet size={16} />
            <span>{t('orders.exportBtn')}</span>
          </button>

          <button
            type="button"
            className="btn btn-primary btn-icon"
            onClick={() => {
              setShowPlansModal(true);
              fetchWeeklyPlans();
            }}
            title={t('orders.weeklyPlans')}
          >
            <Calendar size={16} />
            <span>{t('orders.weeklyPlans')}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => fetchOrders(true)}
            disabled={refreshing}
            title={t('common.refresh')}
          >
            <RefreshCw size={16} className={refreshing ? 'icon-spin' : ''} />
            <span>{t('common.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Status Filter Tabs */}
      <div className="status-tabs-container">
        <div className="status-tabs" role="tablist">
          {statusFilters.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              className={`status-tab ${statusFilter === tab.key ? 'active' : ''}`}
              onClick={() => handleStatusChange(tab.key)}
            >
              <span>{tab.label}</span>
              {tab.key === 'NEW' && (
                <span className="tab-pill-badge">{t('orders.newBadge')}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="orders-filter-bar">
        <div className="search-input-wrapper">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder={t('orders.searchPlaceholder')}
            value={searchTerm}
            onChange={handleSearchChange}
          />
          {searchTerm && (
            <button
              type="button"
              className="clear-search-btn"
              onClick={() => {
                setSearchTerm('');
                updateUrlParams(statusFilter, typeFilter, pickupFilter, '', startDate, endDate, 1);
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Order Type Filter Tabs */}
        <div className="order-type-tabs" style={{ display: 'flex', gap: '4px', background: 'var(--bg-card, #fff)', padding: '4px', borderRadius: '8px', border: '1px solid var(--border-color, #e2e8f0)' }}>
          <button
            type="button"
            className={`btn-sm ${typeFilter === 'ALL' ? 'btn btn-primary' : 'btn btn-ghost'}`}
            onClick={() => handleTypeChange('ALL')}
            style={{ padding: '4px 10px', fontSize: '0.85rem' }}
          >
            {t('orders.typeAll')}
          </button>
          <button
            type="button"
            className={`btn-sm ${typeFilter === 'INSTANT' ? 'btn btn-primary' : 'btn btn-ghost'}`}
            onClick={() => handleTypeChange('INSTANT')}
            style={{ padding: '4px 10px', fontSize: '0.85rem' }}
          >
            {t('orders.typeInstant')}
          </button>
          <button
            type="button"
            className={`btn-sm ${typeFilter === 'SCHEDULED' ? 'btn btn-primary' : 'btn btn-ghost'}`}
            onClick={() => handleTypeChange('SCHEDULED')}
            style={{ padding: '4px 10px', fontSize: '0.85rem' }}
          >
            {t('orders.typeScheduled')}
          </button>
        </div>

        {/* Pickup Date Filter Dropdown / Buttons */}
        <div className="pickup-filter-group" style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--text-muted, #64748b)', marginInlineEnd: '4px' }}>
            {t('orders.pickupDate')}:
          </span>
          <button
            type="button"
            className={`btn-sm ${pickupFilter === 'ALL' ? 'btn btn-secondary' : 'btn btn-outline'}`}
            onClick={() => handlePickupChange('ALL')}
            style={{ padding: '4px 8px', fontSize: '0.8rem' }}
          >
            {t('orders.pickupAll')}
          </button>
          <button
            type="button"
            className={`btn-sm ${pickupFilter === 'TODAY' ? 'btn btn-secondary' : 'btn btn-outline'}`}
            onClick={() => handlePickupChange('TODAY')}
            style={{ padding: '4px 8px', fontSize: '0.8rem' }}
          >
            {t('orders.pickupToday')}
          </button>
          <button
            type="button"
            className={`btn-sm ${pickupFilter === 'UPCOMING' ? 'btn btn-secondary' : 'btn btn-outline'}`}
            onClick={() => handlePickupChange('UPCOMING')}
            style={{ padding: '4px 8px', fontSize: '0.8rem' }}
          >
            {t('orders.pickupUpcoming')}
          </button>
        </div>

        <div className="date-filter-group">
          <div className="date-input-wrap">
            <span className="date-label">{t('overview.startDate')}</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
                updateUrlParams(statusFilter, typeFilter, pickupFilter, searchTerm, e.target.value, endDate, 1);
              }}
            />
          </div>
          <div className="date-input-wrap">
            <span className="date-label">{t('overview.endDate')}</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
                updateUrlParams(statusFilter, typeFilter, pickupFilter, searchTerm, startDate, e.target.value, 1);
              }}
            />
          </div>

          {(startDate || endDate || searchTerm || typeFilter !== 'ALL' || pickupFilter !== 'ALL') && (
            <button
              type="button"
              className="btn btn-outline btn-sm clear-btn"
              onClick={handleClearFilters}
            >
              {t('orders.clearFilter')}
            </button>
          )}
        </div>
      </div>

      {/* Conflict banner */}
      {conflictError && (
        <div className="alert-banner alert-warning" role="alert">
          <AlertTriangle size={18} />
          <span>{conflictError}</span>
        </div>
      )}

      {/* Loading & Empty States */}
      {loading ? (
        <div className="card loading-card">
          <div className="spinner"></div>
          <p>{t('common.loading')}</p>
        </div>
      ) : orders.length === 0 ? (
        <div className="card empty-card">
          <p className="empty-title">{t('orders.empty')}</p>
          {(searchTerm || startDate || endDate || typeFilter !== 'ALL' || pickupFilter !== 'ALL') && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleClearFilters}
            >
              {t('orders.clearFilter')}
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
                  <th>{t('orders.orderNumber')}</th>
                  <th>{t('orders.customer')}</th>
                  <th>{t('orders.items')}</th>
                  <th>{t('orders.total')}</th>
                  <th>{t('orders.status')}</th>
                  <th>{t('orders.time')}</th>
                  <th style={{ textAlign: isRtl ? 'left' : 'right' }}>{t('orders.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order._id} className="order-row">
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <span className="order-number-tag">{order.orderNumber}</span>
                        {order.isScheduled && (
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.75rem', background: '#e0f2fe', color: '#0369a1', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                              📅 {order.pickupDate}
                            </span>
                            {order.planNumber && (
                              <span style={{ fontSize: '0.75rem', background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                                {order.planNumber}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="customer-cell">
                        <strong className="customer-name">{order.customer?.name}</strong>
                        <span className="customer-phone" dir="ltr">{order.customer?.phone}</span>
                      </div>
                    </td>
                    <td>
                      <div className="items-summary-cell">
                        {order.items?.map((item, idx) => (
                          <span key={idx} className="item-token">
                            {item.quantity}× {locale === 'ar' && item.name?.ar ? item.name.ar : item.name?.en}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <span className="total-price-cell">
                        {formatCurrency(order.total, order.currency)}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                        {t(`status.${order.status}` as any)}
                      </span>
                    </td>
                    <td>
                      <span className="order-date-cell">
                        {formatDateTime(order.createdAt)}
                      </span>
                    </td>
                    <td style={{ textAlign: isRtl ? 'left' : 'right' }}>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => navigate(`/orders/${order.orderNumber}`)}
                        >
                          <Eye size={16} />
                          <span>{t('orders.viewDetails')}</span>
                        </button>
                        {order.status !== 'COMPLETED' && order.status !== 'CANCELLED' && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            onClick={() => setCancellingOrder(order)}
                          >
                            <span>{t('orders.cancelOrder')}</span>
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
            {orders.map((order) => (
              <div key={order._id} className="mobile-order-card card">
                <div className="mobile-card-header">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span className="order-number-tag">{order.orderNumber}</span>
                    {order.isScheduled && (
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '2px' }}>
                        <span style={{ fontSize: '0.72rem', background: '#e0f2fe', color: '#0369a1', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                          📅 {order.pickupDate}
                        </span>
                        {order.planNumber && (
                          <span style={{ fontSize: '0.72rem', background: '#fef3c7', color: '#92400e', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                            {order.planNumber}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                    {t(`status.${order.status}` as any)}
                  </span>
                </div>

                <div className="mobile-card-customer">
                  <div className="info-item">
                    <User size={15} className="text-muted" />
                    <strong>{order.customer?.name}</strong>
                  </div>
                  <div className="info-item" dir="ltr">
                    <Phone size={15} className="text-muted" />
                    <span>{order.customer?.phone}</span>
                  </div>
                </div>

                <div className="mobile-card-items">
                  {order.items?.map((item, idx) => (
                    <div key={idx} className="mobile-item-line">
                      <span>{locale === 'ar' && item.name?.ar ? item.name.ar : item.name?.en}</span>
                      <span className="mobile-item-qty">×{item.quantity}</span>
                    </div>
                  ))}
                </div>

                <div className="mobile-card-footer">
                  <div className="mobile-price-time">
                    <span className="mobile-total">{formatCurrency(order.total, order.currency)}</span>
                    <span className="mobile-time">{formatDateTime(order.createdAt)}</span>
                  </div>
                  <div className="mobile-card-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => navigate(`/orders/${order.orderNumber}`)}
                    >
                      <Eye size={16} />
                      <span>{t('orders.viewDetails')}</span>
                    </button>
                    {order.status !== 'COMPLETED' && order.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        className="btn btn-outline-danger btn-sm"
                        onClick={() => setCancellingOrder(order)}
                      >
                        <span>{t('orders.cancelOrder')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination Controls */}
          <div className="pagination-bar">
            <span className="pagination-info">
              {t('orders.page')} <strong>{page}</strong> {t('orders.of')} <strong>{totalPages}</strong> ({total} {t('overview.ordersUnit')})
            </span>
            <div className="pagination-buttons">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const prevPage = Math.max(1, page - 1);
                  setPage(prevPage);
                  updateUrlParams(statusFilter, typeFilter, pickupFilter, searchTerm, startDate, endDate, prevPage);
                }}
                disabled={page <= 1}
              >
                {isRtl ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                <span>{t('orders.previous')}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const nextPage = Math.min(totalPages, page + 1);
                  setPage(nextPage);
                  updateUrlParams(statusFilter, typeFilter, pickupFilter, searchTerm, startDate, endDate, nextPage);
                }}
                disabled={page >= totalPages}
              >
                <span>{t('orders.next')}</span>
                {isRtl ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Weekly Plans Inspection Modal */}
      {showPlansModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-box" style={{ maxWidth: '850px', width: '92%' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Calendar size={22} className="text-primary" />
                <h2 className="modal-title">{t('orders.plansModalTitle')}</h2>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setShowPlansModal(false)}
                style={{ cursor: 'pointer', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body" style={{ maxHeight: '65vh', overflowY: 'auto', padding: '12px 0' }}>
              {plansLoading ? (
                <div style={{ textAlign: 'center', padding: '30px' }}>
                  <div className="spinner"></div>
                  <p>{t('common.loading')}</p>
                </div>
              ) : plans.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
                  <p>{t('orders.noPlansFound')}</p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {plans.map((plan) => {
                    const isExpanded = expandedPlanId === plan._id;
                    return (
                      <div
                        key={plan._id}
                        className="card"
                        style={{ border: '1px solid var(--border-color, #e2e8f0)', padding: '14px', borderRadius: '8px' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <strong style={{ fontSize: '1.05rem', color: 'var(--primary, #d97706)' }}>{plan.planNumber}</strong>
                              <span className={`badge ${getStatusBadgeClass(plan.status)}`}>
                                {plan.status}
                              </span>
                              <span style={{ fontSize: '0.8rem', background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px' }}>
                                {plan.days.length} {t('orders.days')}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #64748b)', marginTop: '4px' }}>
                              <span>{plan.customer.name}</span> • <span dir="ltr">{plan.customer.phone}</span>
                              <span style={{ marginInlineStart: '10px' }}>
                                📅 {plan.startDate} → {plan.endDate}
                              </span>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <strong style={{ fontSize: '1.1rem' }}>{formatCurrency(plan.total, plan.currency)}</strong>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setExpandedPlanId(isExpanded ? null : plan._id)}
                            >
                              {isExpanded ? t('orders.collapsePlan') : t('orders.expandPlan')}
                            </button>
                          </div>
                        </div>

                        {/* Daily schedule breakdown */}
                        {isExpanded && (
                          <div style={{ marginTop: '14px', borderTop: '1px solid var(--border-color, #e2e8f0)', paddingTop: '12px' }}>
                            <h4 style={{ fontSize: '0.9rem', marginBottom: '8px', color: 'var(--text-secondary)' }}>
                              {t('orders.dailyBreakdown')}
                            </h4>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {plan.days.map((day) => (
                                <div
                                  key={day.orderNumber}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    padding: '8px 10px',
                                    background: 'var(--bg-card-sub, #f8fafc)',
                                    borderRadius: '6px',
                                    fontSize: '0.85rem'
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <span style={{ fontWeight: 600, minWidth: '90px' }}>📅 {day.pickupDate}</span>
                                    <span className="order-number-tag" style={{ fontSize: '0.8rem' }}>{day.orderNumber}</span>
                                    <span className={`badge ${getStatusBadgeClass(day.status)}`} style={{ fontSize: '0.75rem' }}>
                                      {t(`status.${day.status}` as any)}
                                    </span>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontWeight: 600 }}>{formatCurrency(day.dayTotal, plan.currency)}</span>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => {
                                        setShowPlansModal(false);
                                        navigate(`/orders/${day.orderNumber}`);
                                      }}
                                      style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                                    >
                                      {t('orders.viewDetails')}
                                    </button>
                                    {day.status !== 'COMPLETED' && day.status !== 'CANCELLED' && (
                                      <button
                                        type="button"
                                        className="btn btn-outline-danger btn-sm"
                                        onClick={() => handleCancelDayOrder(day.orderId, day.status)}
                                        style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                                      >
                                        {t('orders.cancelDay')}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="modal-actions" style={{ justifyContent: 'flex-end', marginTop: '12px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowPlansModal(false)}
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancellation Confirmation Modal */}
      {cancellingOrder && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-header">
              <div className="modal-icon warning-icon">
                <AlertTriangle size={24} />
              </div>
              <h2 className="modal-title">{t('orders.cancelConfirmTitle')}</h2>
            </div>
            <p className="modal-message">
              {t('orders.cancelConfirmMessage')}
            </p>
            <div className="modal-order-summary">
              <span>{t('orders.orderNumber')}: <strong>{cancellingOrder.orderNumber}</strong></span>
              <span>{t('orders.customer')}: <strong>{cancellingOrder.customer?.name}</strong></span>
              <span>{t('orders.total')}: <strong>{formatCurrency(cancellingOrder.total, cancellingOrder.currency)}</strong></span>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setCancellingOrder(null)}
                disabled={cancelLoading}
              >
                {t('orders.keepOrder')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmCancel}
                disabled={cancelLoading}
              >
                {cancelLoading ? t('common.loading') : t('orders.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Export Modal */}
      {showExportModal && (() => {
        const formatTzDate = (date: Date) =>
          new Intl.DateTimeFormat('en-CA', {
            timeZone: appTimezone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
          }).format(date);

        const now = new Date();
        const todayTz = formatTzDate(now);
        const daysAgoTz = (days: number) => formatTzDate(new Date(now.getTime() - days * 24 * 60 * 60 * 1000));

        const selectedSummary =
          exportPeriod === 'today'
            ? `${t('orders.exportToday')} (${todayTz})`
            : exportPeriod === 'last7days'
            ? `${t('orders.exportLast7Days')} (${daysAgoTz(6)} → ${todayTz})`
            : exportPeriod === 'last30days'
            ? `${t('orders.exportLast30Days')} (${daysAgoTz(29)} → ${todayTz})`
            : exportStartDate && exportEndDate
            ? `${t('orders.exportCustom')} (${exportStartDate} → ${exportEndDate})`
            : t('orders.exportCustom');

        const activeFilterParts: string[] = [];
        if (statusFilter !== 'ALL') activeFilterParts.push(`${t('orders.status')}: ${t(`status.${statusFilter}` as any)}`);
        if (typeFilter !== 'ALL') {
          activeFilterParts.push(
            typeFilter === 'INSTANT' ? t('orders.typeInstant') : t('orders.typeScheduled')
          );
        }
        if (pickupFilter !== 'ALL') {
          activeFilterParts.push(
            `${t('orders.pickupDate')}: ${pickupFilter === 'TODAY' ? t('orders.pickupToday') : t('orders.pickupUpcoming')}`
          );
        }
        if (searchTerm.trim()) activeFilterParts.push(`"${searchTerm.trim()}"`);

        const handleExportSubmit = async () => {
          setExportError(null);
          if (exportPeriod === 'custom') {
            if (!exportStartDate || !exportEndDate || exportEndDate < exportStartDate) {
              setExportError(t('orders.exportInvalidCustom'));
              return;
            }
          }

          try {
            setExporting(true);
            const params = new URLSearchParams();
            params.append('period', exportPeriod);
            params.append('locale', locale);
            params.append('timezone', appTimezone);
            if (exportPeriod === 'custom') {
              params.append('startDate', exportStartDate);
              params.append('endDate', exportEndDate);
            }
            if (applyExportFilters) {
              if (statusFilter !== 'ALL') params.append('status', statusFilter);
              if (typeFilter !== 'ALL') params.append('type', typeFilter.toLowerCase());
              if (pickupFilter !== 'ALL') params.append('pickupDateFilter', pickupFilter.toLowerCase());
              if (searchTerm.trim()) params.append('search', searchTerm.trim());
            }

            await downloadAdminFile(
              `/api/admin/orders/export?${params.toString()}`,
              `orders-export-${exportPeriod}-${todayTz}.xlsx`
            );
            setShowExportModal(false);
          } catch (err: any) {
            if (err.code === 'NO_ORDERS_FOUND') {
              setExportError(t('orders.exportEmptyError'));
            } else if (err.code === 'VALIDATION_ERROR') {
              setExportError(err.message || t('orders.exportInvalidCustom'));
            } else {
              setExportError(err.message || t('orders.exportGenericError'));
            }
          } finally {
            setExporting(false);
          }
        };

        return (
          <div className="modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal-box modal-box-wide" style={{ maxWidth: '560px', width: '94%' }}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FileSpreadsheet size={22} className="text-primary" />
                  <h2 className="modal-title">{t('orders.exportTitle')}</h2>
                </div>
                <button
                  type="button"
                  className="modal-close-icon-btn"
                  onClick={() => setShowExportModal(false)}
                  disabled={exporting}
                  aria-label={t('common.close')}
                >
                  <X size={20} />
                </button>
              </div>

              <p className="modal-message" style={{ marginBottom: '14px' }}>
                {t('orders.exportSubtitle')}
              </p>

              {/* Period Buttons */}
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, marginBottom: '8px' }}>
                  {t('orders.exportPeriodLabel')}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: '8px' }}>
                  {(
                    [
                      { key: 'today', label: t('orders.exportToday') },
                      { key: 'last7days', label: t('orders.exportLast7Days') },
                      { key: 'last30days', label: t('orders.exportLast30Days') },
                      { key: 'custom', label: t('orders.exportCustom') }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`btn btn-sm ${exportPeriod === opt.key ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => {
                        setExportPeriod(opt.key);
                        setExportError(null);
                      }}
                      disabled={exporting}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Date Range Inputs */}
              {exportPeriod === 'custom' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div className="date-input-wrap" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <span className="date-label">{t('orders.exportStartDate')}</span>
                    <input
                      type="date"
                      value={exportStartDate}
                      onChange={(e) => {
                        setExportStartDate(e.target.value);
                        setExportError(null);
                      }}
                      disabled={exporting}
                    />
                  </div>
                  <div className="date-input-wrap" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <span className="date-label">{t('orders.exportEndDate')}</span>
                    <input
                      type="date"
                      value={exportEndDate}
                      onChange={(e) => {
                        setExportEndDate(e.target.value);
                        setExportError(null);
                      }}
                      disabled={exporting}
                    />
                  </div>
                </div>
              )}

              {/* Selected Period Summary & Timezone Info */}
              <div className="modal-order-summary" style={{ marginBottom: '14px', gap: '6px' }}>
                <div>
                  <span>{t('orders.exportSelectedSummary')}: </span>
                  <strong dir="auto">{selectedSummary}</strong>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {t('orders.exportTimezoneNote').replace('{{timezone}}', appTimezone)}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {t('orders.exportAllPagesNote')}
                </div>
              </div>

              {/* Active Table Filters Notice */}
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius)',
                  border: '1px solid var(--border)',
                  background: '#fafaf9',
                  marginBottom: '14px',
                  fontSize: '0.83rem'
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: '4px' }}>{t('orders.exportFiltersTitle')}</div>
                {activeFilterParts.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>{t('orders.exportFiltersNone')}</p>
                ) : (
                  <>
                    <p style={{ color: 'var(--text-main)', marginBottom: '6px' }}>
                      {activeFilterParts.join(' • ')}
                    </p>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={applyExportFilters}
                        onChange={(e) => setApplyExportFilters(e.target.checked)}
                        disabled={exporting}
                      />
                      <span>{t('orders.exportApplyFilters')}</span>
                    </label>
                    {!applyExportFilters && (
                      <p style={{ color: 'var(--text-muted)', marginTop: '4px', fontSize: '0.78rem' }}>
                        {t('orders.exportFiltersSkipped')}
                      </p>
                    )}
                  </>
                )}
              </div>

              {exportError && (
                <div className="alert-banner alert-error" role="alert" style={{ marginBottom: '14px' }}>
                  <AlertCircle size={18} />
                  <span>{exportError}</span>
                </div>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowExportModal(false)}
                  disabled={exporting}
                >
                  {t('common.close')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-icon"
                  onClick={handleExportSubmit}
                  disabled={exporting}
                >
                  {exporting ? (
                    <>
                      <RefreshCw size={16} className="icon-spin" />
                      <span>{t('orders.exportDownloading')}</span>
                    </>
                  ) : (
                    <>
                      <Download size={16} />
                      <span>{t('orders.exportDownloadBtn')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
