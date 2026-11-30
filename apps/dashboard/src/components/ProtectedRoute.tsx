import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.js';
import { useLanguage } from '../context/LanguageContext.js';
import { Sidebar } from './Sidebar.js';
import { NotificationCenter } from './NotificationCenter.js';

export const ProtectedRoute: React.FC = () => {
  const { admin, loading } = useAuth();
  const { t } = useLanguage();

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner"></div>
        <p>{t('common.loading')}</p>
      </div>
    );
  }

  if (!admin) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="dashboard-layout">
      <Sidebar />
      <main className="dashboard-main">
        <div className="dashboard-topbar">
          <div className="topbar-left-zone">
            <NotificationCenter />
          </div>
        </div>
        <div className="dashboard-content">
          <Outlet />
        </div>
      </main>
    </div>
  );
};
