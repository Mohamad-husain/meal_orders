import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  User,
  Phone,
  Check,
  X,
  ChefHat,
  ShoppingBag,
  AlertTriangle,
  AlertCircle,
  FileText
} from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useLanguage } from '../context/LanguageContext.js';

interface OrderItem {
  mealId: string;
  name: { en: string; ar?: string };
  unitPrice: number;
  quantity: number;
  subtotalInCents: number;
}

interface OrderDetail {
  _id: string;
  orderNumber: string;
  customer: { name: string; phone: string };
  items: OrderItem[];
  total: number;
  currency: string;
  notes?: string;
  status: 'NEW' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  planId?: string;
  planNumber?: string;
  pickupDate?: string;
  isScheduled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export const OrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [conflictMessage, setConflictMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [showCancelModal, setShowCancelModal] = useState(false);

  const { t, locale, formatCurrency, formatDateTime, getLocalizedText } = useLanguage();
  const navigate = useNavigate();
  const isRtl = locale === 'ar';

  const fetchOrderDetail = React.useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      const data = await apiRequest<{ success: boolean; order: OrderDetail }>(
        `/api/admin/orders/${id}`
      );
      setOrder(data.order);
    } catch (err) {
      console.error('Failed to fetch order', err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchOrderDetail();
  }, [fetchOrderDetail]);

  const handleUpdateStatus = async (targetStatus: string) => {
    if (!order) return;
    setUpdating(true);
    setConflictMessage('');
    setSuccessMessage('');

    try {
      const res = await apiRequest<{ success: boolean; order: OrderDetail }>(
        `/api/admin/orders/${order._id}/status`,
        {
          method: 'PATCH',
          data: {
            status: targetStatus,
            expectedStatus: order.status
          }
        }
      );

      if (res.success && res.order) {
        setOrder(res.order);
        setSuccessMessage(t('orderDetail.statusUpdated'));
        setShowCancelModal(false);
      }
    } catch (err: any) {
      if (err.code === 'ORDER_STATUS_CONFLICT') {
        setConflictMessage(t('orders.conflictError'));
        if (err.data?.order) {
          setOrder(err.data.order);
        } else {
          await fetchOrderDetail();
        }
      } else {
        alert(err.message || 'Failed to update order status');
      }
    } finally {
      setUpdating(false);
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

  if (loading) {
    return (
      <div className="card loading-card">
        <div className="spinner"></div>
        <p>{t('common.loading')}</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="order-detail-container">
        <div className="alert-banner alert-error">
          <AlertCircle size={20} />
          <span>Order not found</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary mt-4"
          onClick={() => navigate('/orders')}
        >
          {t('orderDetail.back')}
        </button>
      </div>
    );
  }

  return (
    <div className="order-detail-container">
      {/* Back button */}
      <div className="detail-top-nav">
        <button
          type="button"
          className="btn btn-secondary btn-sm back-nav-btn"
          onClick={() => navigate('/orders')}
        >
          {isRtl ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
          <span>{t('orderDetail.back')}</span>
        </button>
      </div>

      {/* Header bar */}
      <div className="order-detail-header-card card">
        <div className="order-detail-header-info">
          <div className="order-header-row">
            <span className="order-number-large">{order.orderNumber}</span>
            <span className={`badge badge-lg ${getStatusBadgeClass(order.status)}`}>
              {t(`status.${order.status}` as any)}
            </span>
          </div>

          <div className="order-header-meta">
            <div className="meta-item">
              <Clock size={16} className="text-muted" />
              <span>{formatDateTime(order.createdAt)}</span>
            </div>
            {order.isScheduled && (
              <div className="meta-item scheduled-badge-tag" style={{ background: '#e0f2fe', color: '#0369a1', padding: '4px 8px', borderRadius: '4px', fontWeight: 600 }}>
                <span>📅 {t('orders.pickupDate')}: {order.pickupDate}</span>
                {order.planNumber && (
                  <span style={{ marginInlineStart: '6px' }}>({t('orders.plan')}: {order.planNumber})</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Conflict / Success alerts */}
      {conflictMessage && (
        <div className="alert-banner alert-warning" role="alert">
          <AlertTriangle size={20} />
          <span>{conflictMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="alert-banner alert-success" role="alert">
          <Check size={20} />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Main Grid: Details + Actions */}
      <div className="order-detail-grid">
        {/* Left Column: Customer & Notes & Status Progression */}
        <div className="order-detail-col">
          {/* Customer Card */}
          <div className="card customer-info-card">
            <h3 className="card-title">{t('orderDetail.customerInfo')}</h3>
            <div className="customer-info-list">
              <div className="customer-info-item">
                <User size={18} className="text-muted" />
                <div>
                  <span className="info-field-label">{t('orders.customer')}</span>
                  <strong className="info-field-val">{order.customer.name}</strong>
                </div>
              </div>
              <div className="customer-info-item">
                <Phone size={18} className="text-muted" />
                <div>
                  <span className="info-field-label">{t('orders.phone')}</span>
                  <span className="info-field-val font-mono" dir="ltr">{order.customer.phone}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Notes Card */}
          <div className="card notes-card">
            <div className="card-header-simple">
              <FileText size={18} className="text-muted" />
              <h3 className="card-title">{t('orderDetail.notes')}</h3>
            </div>
            <p className="order-notes-content">
              {order.notes ? order.notes : t('orderDetail.noNotes')}
            </p>
          </div>

          {/* Status Progression Controls Card */}
          <div className="card actions-control-card">
            <h3 className="card-title">{t('orderDetail.changeStatus')}</h3>
            <div className="action-buttons-stack">
              {order.status === 'NEW' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-lg w-full"
                    disabled={updating}
                    onClick={() => handleUpdateStatus('PREPARING')}
                  >
                    <ChefHat size={18} />
                    <span>{t('orderDetail.btnPrepare')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-danger w-full"
                    disabled={updating}
                    onClick={() => setShowCancelModal(true)}
                  >
                    <X size={16} />
                    <span>{t('orderDetail.btnCancel')}</span>
                  </button>
                </>
              )}

              {order.status === 'PREPARING' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-lg w-full"
                    disabled={updating}
                    onClick={() => handleUpdateStatus('READY')}
                  >
                    <ShoppingBag size={18} />
                    <span>{t('orderDetail.btnReady')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-danger w-full"
                    disabled={updating}
                    onClick={() => setShowCancelModal(true)}
                  >
                    <X size={16} />
                    <span>{t('orderDetail.btnCancel')}</span>
                  </button>
                </>
              )}

              {order.status === 'READY' && (
                <>
                  <button
                    type="button"
                    className="btn btn-success btn-lg w-full"
                    disabled={updating}
                    onClick={() => handleUpdateStatus('COMPLETED')}
                  >
                    <Check size={18} />
                    <span>{t('orderDetail.btnComplete')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-danger w-full"
                    disabled={updating}
                    onClick={() => setShowCancelModal(true)}
                  >
                    <X size={16} />
                    <span>{t('orderDetail.btnCancel')}</span>
                  </button>
                </>
              )}

              {(order.status === 'COMPLETED' || order.status === 'CANCELLED') && (
                <div className="terminal-status-box">
                  <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                    {t(`status.${order.status}` as any)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Items Breakdown and Total */}
        <div className="order-detail-col">
          <div className="card items-breakdown-card">
            <h3 className="card-title">{t('orderDetail.itemsTitle')}</h3>
            <div className="order-items-table">
              {order.items.map((item, index) => {
                const isKwd = (order.currency || 'EGP').toUpperCase() === 'KWD';
                const factor = isKwd ? 1000 : 100;
                const itemSubtotal =
                  typeof item.subtotalInCents === 'number'
                    ? item.subtotalInCents / factor
                    : Math.round(item.unitPrice * factor) * item.quantity / factor;

                return (
                  <div key={index} className="order-item-detail-row">
                    <div className="item-detail-info">
                      <span className="item-detail-name">
                        {getLocalizedText(item.name)}
                      </span>
                      <span className="item-detail-calc">
                        {item.quantity} × {formatCurrency(item.unitPrice, order.currency)}
                      </span>
                    </div>
                    <div className="item-detail-total">
                      {formatCurrency(itemSubtotal, order.currency)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="order-total-summary">
              <div className="total-line">
                <span className="total-label">{t('orderDetail.total')}</span>
                <span className="total-val">{formatCurrency(order.total, order.currency)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Cancellation Modal */}
      {showCancelModal && (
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
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCancelModal(false)}
                disabled={updating}
              >
                {t('orders.keepOrder')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => handleUpdateStatus('CANCELLED')}
                disabled={updating}
              >
                {updating ? t('common.loading') : t('orders.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
