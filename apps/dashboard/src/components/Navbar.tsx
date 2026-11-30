import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { UtensilsCrossed, ClipboardList, LogOut, Globe, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useLanguage } from '../context/LanguageContext.js';

export const Navbar: React.FC = () => {
  const { admin, logout } = useAuth();
  const { t, locale, toggleLocale } = useLanguage();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <header className="navbar">
      <div className="navbar-container">
        <div className="navbar-brand">
          <UtensilsCrossed className="navbar-icon" size={26} />
          <span className="navbar-title">{t('brand')}</span>
        </div>

        <nav className="navbar-links">
          <NavLink
            to="/meals"
            className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          >
            <UtensilsCrossed size={18} />
            <span>{t('nav.meals')}</span>
          </NavLink>
          <NavLink
            to="/orders"
            className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          >
            <ClipboardList size={18} />
            <span>{t('nav.orders')}</span>
          </NavLink>
        </nav>

        <div className="navbar-actions">
          <button
            type="button"
            className="lang-toggle-btn"
            onClick={toggleLocale}
            title={locale === 'en' ? 'التحويل إلى العربية' : 'Switch to English'}
          >
            <Globe size={18} />
            <span className="lang-text">{locale === 'en' ? 'العربية' : 'English'}</span>
          </button>

          {admin && (
            <div className="user-profile">
              <User size={16} />
              <span className="user-email">{admin.email}</span>
            </div>
          )}

          <button
            type="button"
            className="logout-btn"
            onClick={handleLogout}
            title={t('nav.logout')}
          >
            <LogOut size={18} />
            <span className="logout-text">{t('nav.logout')}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
