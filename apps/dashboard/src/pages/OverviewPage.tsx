import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  BellRing,
  ShoppingBag,
  CheckCircle2,
  XCircle,
  Coins,
  RefreshCw,
  Calendar,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  AlertCircle,
  BarChart3,
  Award
} from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useLanguage } from '../context/LanguageContext.js';

interface OverviewMetrics {
  newOrdersNow: number;
  totalOrdersInPeriod: number;
  completedOrders: number;
  cancelledOrders: number;
  completedOrdersValue: number;
  completedOrdersValueInCents: number;
  avgCompletedOrderValue: number | null;
  totalsByCurrency?: Record<string, { total: number; totalInCents: number; count: number }>;
}

interface StatusStat {
  status: 'NEW' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  count: number;
  percentage: number;
}

interface VolumeBucket {
  key: string;
  label: string;
  count: number;
  completedCount: number;
  completedValue: number;
}

interface TopMeal {
  mealId: string;
  name: { en: string; ar?: string };
  totalQuantity: number;
  totalSales: number;
}

interface RecentOrder {
  _id: string;
  orderNumber: string;
  customer: { name: string; phone: string };
  status: string;
  total: number;
  currency?: string;
  itemCount: number;
  createdAt: string;
}

interface TodayMetrics {
  timezone: string;
  startDate: string;
  endDate: string;
  ordersCount: number;
  completedOrdersCount: number;
  revenue: number;
  revenueInCents: number;
  currency: string;
  revenueByCurrency: Record<string, { total: number; totalInCents: number; count: number }>;
}

interface AnalyticsData {
  currency: string;
  primaryCompletedCurrency?: string;
  today?: TodayMetrics;
  range: {
    period: string;
    startDate: string;
    endDate: string;
    isSingleDay: boolean;
    timezone: string;
  };
  metrics: OverviewMetrics;
  statusBreakdown: StatusStat[];
  orderVolume: VolumeBucket[];
  topMeals: TopMeal[];
  recentOrders: RecentOrder[];
}

export const OverviewPage: React.FC = () => {
  const { t, locale, formatCurrency: formatCurrencyWithCode } = useLanguage();
  const isRtl = locale === 'ar';

  const [period, setPeriod] = useState<'today' | 'last7days' | 'last30days' | 'custom'>('today');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredBucket, setHoveredBucket] = useState<VolumeBucket | null>(null);

  const fetchAnalytics = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      params.append('period', period);
      params.append('timezone', 'Asia/Jerusalem');

      if (period === 'custom') {
        if (customStart) params.append('startDate', customStart);
        if (customEnd) params.append('endDate', customEnd);
      }

      const res = await apiRequest<AnalyticsData>(`/api/admin/analytics/overview?${params.toString()}`);
      setData(res);
    } catch (err: any) {
      console.error('Failed to load analytics:', err);
      setError(err.message || t('overview.error'));
    } finally {
      setLoading(false);
    }
  }, [period, customStart, customEnd, t]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (customStart && customEnd) {
      fetchAnalytics();
    }
  };

  const activeAnalyticsCurrency = data?.primaryCompletedCurrency || data?.currency || 'KWD';

  const formatMetricCurrency = (val: number | null | undefined, curr: string = activeAnalyticsCurrency) => {
    if (val === null || val === undefined) return '—';
    return formatCurrencyWithCode(val, curr);
  };

  const formatTime = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
        timeZone: 'Asia/Jerusalem',
        hour: 'numeric',
        minute: 'numeric',
        hour12: true
      }).format(d);
    } catch {
      return isoString;
    }
  };

  const getStatusBadgeClass = (st: string) => {
    switch (st) {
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

  const getLocalizedMealName = (nameObj?: { en: string; ar?: string }) => {
    if (!nameObj) return '';
    if (locale === 'ar' && nameObj.ar) return nameObj.ar;
    return nameObj.en;
  };

  // SVG Chart calculation
  const volumeData = data?.orderVolume || [];
  const maxVolume = Math.max(...volumeData.map(v => v.count), 5);
  const chartHeight = 160;
  const chartWidth = 600;
  const paddingX = 30;
  const paddingY = 25;
  const plotWidth = chartWidth - paddingX * 2;
  const plotHeight = chartHeight - paddingY * 2;

  const barCount = volumeData.length;
  const barWidth = Math.max(4, Math.floor((plotWidth / Math.max(barCount, 1)) * 0.65));
  const slotWidth = plotWidth / Math.max(barCount, 1);

  return (
    <div className="overview-page">
      {/* Header and Controls */}
      <div className="page-header">
        <div className="page-header-text">
          <h1 className="page-title">{t('overview.title')}</h1>
          <p className="page-subtitle">{t('overview.subtitle')}</p>
        </div>

        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={fetchAnalytics}
            disabled={loading}
            title={t('overview.refresh')}
          >
            <RefreshCw size={16} className={loading ? 'icon-spin' : ''} />
            <span>{t('overview.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Fixed Daily Summary Cards (Always Today in APP_TIMEZONE) */}
      {loading && !data ? (
        <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          <div className="stat-card highlight-card">
            <div className="stat-card-header">
              <span className="stat-label">{t('overview.todayRevenue')}</span>
              <div className="stat-icon-wrapper primary-icon">
                <Coins size={20} />
              </div>
            </div>
            <div className="stat-value-large">...</div>
            <div className="stat-card-footer">
              <span className="stat-sub">{t('overview.loading')}</span>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-label">{t('overview.todayOrdersCount')}</span>
              <div className="stat-icon-wrapper">
                <ShoppingBag size={20} />
              </div>
            </div>
            <div className="stat-value">...</div>
            <div className="stat-card-footer">
              <span className="stat-sub">{t('overview.loading')}</span>
            </div>
          </div>
        </div>
      ) : data?.today ? (
        (() => {
          const storeCurr = (data.today.currency || data.currency || 'KWD').toUpperCase();
          const revenueEntries = Object.entries(data.today.revenueByCurrency || {}).sort(([a], [b]) => {
            if (a === storeCurr) return -1;
            if (b === storeCurr) return 1;
            return a.localeCompare(b);
          });

          return (
            <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
              {/* Card 1: Today's Revenue */}
              <div className="stat-card highlight-card">
                <div className="stat-card-header">
                  <span className="stat-label">{t('overview.todayRevenue')}</span>
                  <div className="stat-icon-wrapper primary-icon">
                    <Coins size={20} />
                  </div>
                </div>

                {revenueEntries.length === 0 ? (
                  <div className="stat-value-large" dir="ltr">
                    {formatCurrencyWithCode(0, storeCurr)}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '6px' }}>
                    <div className="stat-value-large" dir="ltr" style={{ marginBottom: 0 }}>
                      {formatCurrencyWithCode(revenueEntries[0][1].total, revenueEntries[0][0])}
                    </div>
                    {revenueEntries.length > 1 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                        {revenueEntries.slice(1).map(([curr, val]) => (
                          <span
                            key={curr}
                            dir="ltr"
                            style={{
                              fontSize: '0.95rem',
                              fontWeight: 700,
                              color: 'var(--text-main)',
                              background: 'var(--bg-main)',
                              border: '1px solid var(--border)',
                              padding: '2px 8px',
                              borderRadius: '6px'
                            }}
                          >
                            {formatCurrencyWithCode(val.total, curr)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="stat-card-footer">
                  <span className="stat-sub">{t('overview.todayRevenueSubtitle')}</span>
                </div>
              </div>

              {/* Card 2: Today's Orders Count */}
              <div className="stat-card">
                <div className="stat-card-header">
                  <span className="stat-label">{t('overview.todayOrdersCount')}</span>
                  <div className="stat-icon-wrapper">
                    <ShoppingBag size={20} />
                  </div>
                </div>
                <div className="stat-value">{data.today.ordersCount}</div>
                <div className="stat-card-footer">
                  <span className="stat-sub">{t('overview.todayOrdersSubtitle')}</span>
                </div>
              </div>
            </div>
          );
        })()
      ) : null}

      {/* Period Filter Bar */}
      <div className="period-filter-card">
        <div className="period-tabs" role="tablist" aria-label={t('overview.period')}>
          <button
            type="button"
            role="tab"
            aria-selected={period === 'today'}
            className={`period-tab ${period === 'today' ? 'active' : ''}`}
            onClick={() => setPeriod('today')}
          >
            {t('overview.today')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === 'last7days'}
            className={`period-tab ${period === 'last7days' ? 'active' : ''}`}
            onClick={() => setPeriod('last7days')}
          >
            {t('overview.last7days')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === 'last30days'}
            className={`period-tab ${period === 'last30days' ? 'active' : ''}`}
            onClick={() => setPeriod('last30days')}
          >
            {t('overview.last30days')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === 'custom'}
            className={`period-tab ${period === 'custom' ? 'active' : ''}`}
            onClick={() => setPeriod('custom')}
          >
            <Calendar size={14} />
            <span>{t('overview.custom')}</span>
          </button>
        </div>

        {/* Custom Range Picker */}
        {period === 'custom' && (
          <form className="custom-range-form" onSubmit={handleApplyCustom}>
            <div className="range-input-group">
              <label htmlFor="custom-start">{t('overview.startDate')}</label>
              <input
                id="custom-start"
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                required
              />
            </div>
            <div className="range-input-group">
              <label htmlFor="custom-end">{t('overview.endDate')}</label>
              <input
                id="custom-end"
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              {t('overview.apply')}
            </button>
          </form>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div className="alert-banner alert-error" role="alert">
          <AlertCircle size={20} />
          <span>{error}</span>
          <button type="button" className="btn-link" onClick={fetchAnalytics}>
            {t('overview.retry')}
          </button>
        </div>
      )}

      {/* Live Attention Card: New Orders Now */}
      {data && (
        <div className={`new-orders-card ${data.metrics.newOrdersNow > 0 ? 'pulse-attention' : ''}`}>
          <div className="new-orders-content">
            <div className="new-orders-icon">
              <BellRing size={24} />
            </div>
            <div className="new-orders-info">
              <span className="new-orders-label">{t('overview.newOrdersNow')}</span>
              <span className="new-orders-number">{data.metrics.newOrdersNow}</span>
            </div>
          </div>
          <Link to="/orders?status=NEW" className="new-orders-link btn btn-outline btn-sm">
            <span>{t('overview.viewNewOrders')}</span>
            {isRtl ? <ArrowLeft size={16} /> : <ArrowRight size={16} />}
          </Link>
        </div>
      )}

      {/* Main KPI Stat Cards */}
      {data && (
        <div className="stats-grid">
          {/* Completed Orders Value (قيمة الطلبات المكتملة) */}
          <div className="stat-card highlight-card">
            <div className="stat-card-header">
              <span className="stat-label">{t('overview.completedOrdersValue')}</span>
              <div className="stat-icon-wrapper primary-icon">
                <Coins size={20} />
              </div>
            </div>
            <div className="stat-value-large" dir="ltr">
              {formatMetricCurrency(data.metrics.completedOrdersValue)}
            </div>
            <div className="stat-card-footer">
              <span className="stat-sub">
                {t('overview.avgCompletedOrderValue')}:{' '}
                <span dir="ltr">{formatMetricCurrency(data.metrics.avgCompletedOrderValue)}</span>
              </span>
              {data.metrics.totalsByCurrency && Object.keys(data.metrics.totalsByCurrency).length > 1 && (
                <div className="currency-breakdown-sub" style={{ marginTop: '6px', fontSize: '0.75rem', opacity: 0.9, display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {Object.entries(data.metrics.totalsByCurrency).map(([curr, val]) => (
                    <span key={curr} dir="ltr">
                      {formatCurrencyWithCode(val.total, curr)} ({val.count})
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Total Orders In Period */}
          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-label">{t('overview.totalOrdersInPeriod')}</span>
              <div className="stat-icon-wrapper">
                <ShoppingBag size={20} />
              </div>
            </div>
            <div className="stat-value">{data.metrics.totalOrdersInPeriod}</div>
            <div className="stat-card-footer">
              <span className="stat-sub">{t('overview.period')}: {t(`overview.${data.range.period}` as any)}</span>
            </div>
          </div>

          {/* Completed Orders */}
          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-label">{t('overview.completedOrders')}</span>
              <div className="stat-icon-wrapper success-icon">
                <CheckCircle2 size={20} />
              </div>
            </div>
            <div className="stat-value stat-success">{data.metrics.completedOrders}</div>
            <div className="stat-card-footer">
              <span className="stat-sub">
                {data.metrics.totalOrdersInPeriod > 0
                  ? `${Math.round((data.metrics.completedOrders / data.metrics.totalOrdersInPeriod) * 100)}%`
                  : '—'}
              </span>
            </div>
          </div>

          {/* Cancelled Orders */}
          <div className="stat-card">
            <div className="stat-card-header">
              <span className="stat-label">{t('overview.cancelledOrders')}</span>
              <div className="stat-icon-wrapper danger-icon">
                <XCircle size={20} />
              </div>
            </div>
            <div className="stat-value stat-danger">{data.metrics.cancelledOrders}</div>
            <div className="stat-card-footer">
              <span className="stat-sub">
                {data.metrics.totalOrdersInPeriod > 0
                  ? `${Math.round((data.metrics.cancelledOrders / data.metrics.totalOrdersInPeriod) * 100)}%`
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Middle Section: Chart & Status Distribution */}
      {data && (
        <div className="analytics-split-grid">
          {/* Chart Card */}
          <div className="card chart-card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{t('overview.orderVolume')}</h2>
                <p className="card-subtitle">{t('overview.orderVolumeSubtitle')}</p>
              </div>
              <span className="chart-mode-pill">
                {data.range.isSingleDay ? t('overview.chartHourlyNote') : t('overview.chartDailyNote')}
              </span>
            </div>

            <div className="chart-container" tabIndex={0} aria-label={t('overview.orderVolume')}>
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="volume-chart-svg"
                preserveAspectRatio="none"
              >
                {/* Horizontal reference grid lines */}
                {[0, 0.5, 1].map((pct, i) => {
                  const y = paddingY + plotHeight * (1 - pct);
                  const val = Math.round(maxVolume * pct);
                  return (
                    <g key={i}>
                      <line
                        x1={paddingX}
                        y1={y}
                        x2={chartWidth - paddingX}
                        y2={y}
                        stroke="#E7DFD5"
                        strokeDasharray={pct === 0 ? '' : '3 3'}
                        strokeWidth="1"
                      />
                      <text
                        x={paddingX - 6}
                        y={y + 4}
                        fontSize="9"
                        fill="#78716C"
                        textAnchor="end"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Bars */}
                {volumeData.map((bucket, index) => {
                  const x = paddingX + index * slotWidth + (slotWidth - barWidth) / 2;
                  const barH = maxVolume > 0 ? (bucket.count / maxVolume) * plotHeight : 0;
                  const y = paddingY + plotHeight - barH;
                  const isHovered = hoveredBucket?.key === bucket.key;

                  return (
                    <g
                      key={bucket.key}
                      className="chart-bar-group"
                      onMouseEnter={() => setHoveredBucket(bucket)}
                      onMouseLeave={() => setHoveredBucket(null)}
                    >
                      {/* Invisible hover hitbox */}
                      <rect
                        x={paddingX + index * slotWidth}
                        y={paddingY}
                        width={slotWidth}
                        height={plotHeight}
                        fill="transparent"
                        cursor="pointer"
                      />
                      {/* Rendered Bar */}
                      <rect
                        x={x}
                        y={y}
                        width={barWidth}
                        height={Math.max(2, barH)}
                        rx="3"
                        fill={isHovered ? '#9A3412' : '#C2410C'}
                        opacity={bucket.count > 0 ? (isHovered ? 1 : 0.85) : 0.2}
                        className="chart-bar-rect"
                      />
                    </g>
                  );
                })}

                {/* X Axis Labels (sample every 3 or 4 bars if dense) */}
                {volumeData.map((bucket, index) => {
                  const showLabel =
                    volumeData.length <= 10 ||
                    index % Math.ceil(volumeData.length / 8) === 0 ||
                    index === volumeData.length - 1;
                  if (!showLabel) return null;

                  const x = paddingX + index * slotWidth + slotWidth / 2;
                  return (
                    <text
                      key={`lbl-${bucket.key}`}
                      x={x}
                      y={chartHeight - 6}
                      fontSize="9"
                      fill="#78716C"
                      textAnchor="middle"
                    >
                      {data.range.isSingleDay ? bucket.label.split(':')[0] + 'h' : bucket.label.slice(5)}
                    </text>
                  );
                })}
              </svg>

              {/* Hover Tooltip display */}
              {hoveredBucket && (
                <div className="chart-tooltip">
                  <span className="tooltip-title">{hoveredBucket.label}</span>
                  <div className="tooltip-row">
                    <span>{t('overview.totalOrdersInPeriod')}:</span>
                    <strong>{hoveredBucket.count}</strong>
                  </div>
                  <div className="tooltip-row">
                    <span>{t('overview.completedOrders')}:</span>
                    <strong>{hoveredBucket.completedCount}</strong>
                  </div>
                  <div className="tooltip-row">
                    <span>{t('overview.completedOrdersValue')}:</span>
                    <strong>{formatMetricCurrency(hoveredBucket.completedValue)}</strong>
                  </div>
                </div>
              )}
            </div>

            {/* Accessible Screen-reader Table */}
            <div className="sr-only">
              <table>
                <caption>{t('overview.orderVolume')}</caption>
                <thead>
                  <tr>
                    <th>{t('overview.period')}</th>
                    <th>{t('overview.totalOrdersInPeriod')}</th>
                    <th>{t('overview.completedOrders')}</th>
                  </tr>
                </thead>
                <tbody>
                  {volumeData.map(b => (
                    <tr key={b.key}>
                      <td>{b.label}</td>
                      <td>{b.count}</td>
                      <td>{b.completedCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Status Breakdown Card */}
          <div className="card status-card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{t('overview.statusDistribution')}</h2>
                <p className="card-subtitle">
                  {t('overview.totalOrdersInPeriod')}: {data.metrics.totalOrdersInPeriod}
                </p>
              </div>
              <BarChart3 size={18} className="text-muted" />
            </div>

            <div className="status-progress-list">
              {data.statusBreakdown.map(stat => (
                <div key={stat.status} className="status-item-row">
                  <div className="status-row-header">
                    <span className={`status-pill ${getStatusBadgeClass(stat.status)}`}>
                      {t(`status.${stat.status}` as any)}
                    </span>
                    <div className="status-row-counts">
                      <span className="status-count">{stat.count}</span>
                      <span className="status-pct">{stat.percentage}%</span>
                    </div>
                  </div>
                  <div className="progress-track">
                    <div
                      className={`progress-fill ${getStatusBadgeClass(stat.status)}`}
                      style={{ width: `${Math.max(stat.percentage, stat.count > 0 ? 3 : 0)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Section: Top 5 Meals & Recent Orders */}
      {data && (
        <div className="analytics-split-grid bottom-grid">
          {/* Top 5 Ordered Meals */}
          <div className="card top-meals-card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{t('overview.topMeals')}</h2>
                <p className="card-subtitle">{t('overview.topMealsSubtitle')}</p>
              </div>
              <Award size={20} className="icon-gold" />
            </div>

            {data.topMeals.length === 0 ? (
              <div className="card-empty-state">
                <p>{t('overview.noTopMeals')}</p>
              </div>
            ) : (
              <div className="top-meals-table-wrapper">
                <table className="dashboard-table">
                  <thead>
                    <tr>
                      <th style={{ width: 40 }}>{t('overview.rank')}</th>
                      <th>{t('overview.mealName')}</th>
                      <th style={{ textAlign: 'center' }}>{t('overview.quantityOrdered')}</th>
                      <th style={{ textAlign: isRtl ? 'left' : 'right' }}>{t('overview.salesValue')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topMeals.map((meal, index) => (
                      <tr key={meal.mealId}>
                        <td>
                          <span className={`rank-badge rank-${index + 1}`}>
                            {index + 1}
                          </span>
                        </td>
                        <td>
                          <span className="meal-title-strong">
                            {getLocalizedMealName(meal.name)}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="qty-pill">{meal.totalQuantity}</span>
                        </td>
                        <td style={{ textAlign: isRtl ? 'left' : 'right' }}>
                          <span className="sales-value-cell" dir="ltr">
                            {formatMetricCurrency(meal.totalSales)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Orders Overall */}
          <div className="card recent-orders-card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{t('overview.recentOrders')}</h2>
                <p className="card-subtitle">{t('overview.recentOrdersSubtitle')}</p>
              </div>
              <Link to="/orders" className="card-action-link">
                <span>{t('overview.viewAllOrders')}</span>
                {isRtl ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              </Link>
            </div>

            <div className="recent-orders-list">
              {data.recentOrders.length === 0 ? (
                <div className="card-empty-state">
                  <p>{t('orders.empty')}</p>
                </div>
              ) : (
                data.recentOrders.map(order => (
                  <Link
                    key={order._id}
                    to={`/orders/${order.orderNumber}`}
                    className="recent-order-row"
                  >
                    <div className="recent-order-main">
                      <div className="recent-order-head">
                        <span className="order-number-tag">{order.orderNumber}</span>
                        <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                          {t(`status.${order.status}` as any)}
                        </span>
                      </div>
                      <div className="recent-order-meta">
                        <span className="customer-name">{order.customer?.name}</span>
                        <span className="dot-sep">•</span>
                        <span className="order-time">{formatTime(order.createdAt)}</span>
                      </div>
                    </div>
                    <div className="recent-order-price">
                      <span className="order-total" dir="ltr">{formatCurrencyWithCode(order.total, order.currency || 'EGP')}</span>
                      <span className="order-items-count">
                        {order.itemCount} {t('orders.items')}
                      </span>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
