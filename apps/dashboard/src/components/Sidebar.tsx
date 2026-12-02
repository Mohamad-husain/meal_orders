import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardList,
  UtensilsCrossed,
  LogOut,
  Globe,
  User,
  Users,
  Menu,
  X,
  Store
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useLanguage } from '../context/LanguageContext.js';
import { NotificationCenter } from './NotificationCenter.js';

export const Sidebar: React.FC = () => {
  const { admin, logout } = useAuth();
  const { t, locale, toggleLocale } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Handle escape key to close mobile drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  // Prevent body scroll when mobile drawer is open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navItems = [
    {
      to: '/overview',
      label: t('nav.overview'),
      icon: <LayoutDashboard size={20} />
    },
    {
      to: '/orders',
      label: t('nav.orders'),
      icon: <ClipboardList size={20} />
    },
    {
      to: '/meals',
      label: t('nav.meals'),
      icon: <UtensilsCrossed size={20} />
    },
    {
      to: '/users',
      label: t('nav.users'),
      icon: <Users size={20} />
    }
  ];

  return (
    <>
      {/* Mobile Top Header */}
      <header className="mobile-header">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={() => setMobileOpen(true)}
          aria-label={t('nav.menu')}
        >
          <Menu size={24} />
        </button>

        <div className="mobile-brand">
          <Store size={22} className="brand-icon" />
          <span className="brand-text">{t('brand')}</span>
        </div>

        <div className="mobile-actions-group">
          <NotificationCenter />
          <button
            type="button"
            className="mobile-lang-btn"
            onClick={toggleLocale}
            aria-label={locale === 'en' ? 'التحويل إلى العربية' : 'Switch to English'}
          >
            <Globe size={18} />
            <span>{locale === 'en' ? 'عر' : 'EN'}</span>
          </button>
        </div>
      </header>

      {/* Mobile Backdrop Overlay */}
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Sidebar (Desktop fixed sidebar / Mobile slide-out drawer) */}
      <aside className={`dashboard-sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <div className="brand-badge">
              <Store size={24} />
            </div>
            <div className="brand-details">
              <span className="brand-title">{t('brand')}</span>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setMobileOpen(false)}
            aria-label={t('nav.close')}
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="sidebar-nav" aria-label="Main Navigation">
          <ul className="sidebar-menu">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    `sidebar-link ${isActive ? 'active' : ''}`
                  }
                  end={item.to === '/overview'}
                >
                  <span className="link-icon">{item.icon}</span>
                  <span className="link-label">{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        {/* Sidebar Footer (User info, language switcher, logout) */}
        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-action-btn lang-btn"
            onClick={toggleLocale}
          >
            <Globe size={18} />
            <span>{locale === 'en' ? 'العربية' : 'English'}</span>
          </button>

          {admin && (
            <div className="sidebar-user" title={admin.email}>
              <div className="user-avatar">
                <User size={16} />
              </div>
              <div className="user-info">
                <span className="user-role">Administrator</span>
                <span className="user-email">{admin.email}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            className="sidebar-action-btn logout-btn"
            onClick={handleLogout}
          >
            <LogOut size={18} />
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
};
