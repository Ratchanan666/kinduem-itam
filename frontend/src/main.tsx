import React, { lazy, ReactNode, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import './index.css';
import { AuthProvider, useAuth } from './lib/auth';
import { ToastProvider } from './lib/toast';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AssetsPage = lazy(() => import('./pages/AssetsPage'));
const AssetDetailPage = lazy(() => import('./pages/AssetDetailPage'));
const BorrowsPage = lazy(() => import('./pages/BorrowsPage'));
const RequisitionsPage = lazy(() => import('./pages/RequisitionsPage'));
const ConsumablesPage = lazy(() => import('./pages/ConsumablesPage'));
const RepairsPage = lazy(() => import('./pages/RepairsPage'));
const EmployeesPage = lazy(() => import('./pages/EmployeesPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const HandoverDocumentPage = lazy(() => import('./pages/HandoverDocumentPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'));

function Need({ perm, children }: { perm: string | string[]; children: ReactNode }) {
  const { can } = useAuth();
  const allowed = Array.isArray(perm) ? perm.some((p) => can(p)) : can(perm);
  return allowed ? (
    <>{children}</>
  ) : (
    <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
      คุณไม่มีสิทธิ์เข้าถึงหน้านี้
    </div>
  );
}

function Protected({ bare = false }: { bare?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex min-h-screen items-center justify-center text-slate-500">กำลังโหลด...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return bare ? <Outlet /> : <Layout />;
}

const Fallback = () => <div className="py-12 text-center text-sm text-slate-500">กำลังโหลดหน้า...</div>;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Suspense fallback={<Fallback />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<Protected />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/assets" element={<Need perm={['asset.read', 'asset.read_own']}><AssetsPage /></Need>} />
                <Route path="/assets/:id" element={<Need perm={['asset.read', 'asset.read_own']}><AssetDetailPage /></Need>} />
                <Route path="/borrows" element={<Need perm={['borrow.read_all', 'borrow.read_own']}><BorrowsPage /></Need>} />
                <Route path="/requisitions" element={<Need perm={['requisition.read_all', 'requisition.read_own']}><RequisitionsPage /></Need>} />
                <Route path="/consumables" element={<Need perm="consumable.read"><ConsumablesPage /></Need>} />
                <Route path="/repairs" element={<Need perm={['repair.read_all', 'repair.read_own']}><RepairsPage /></Need>} />
                <Route path="/employees" element={<Need perm="employee.read"><EmployeesPage /></Need>} />
                <Route path="/reports" element={<Need perm="report.view"><ReportsPage /></Need>} />
                <Route path="/users" element={<Need perm="user.manage"><UsersPage /></Need>} />
                <Route path="/settings" element={<Need perm="setting.manage"><SettingsPage /></Need>} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/change-password" element={<ChangePasswordPage />} />
              </Route>
              <Route element={<Protected bare />}>
                <Route path="/handover-documents/:id" element={<Need perm={['asset.manage', 'borrow.handover']}><HandoverDocumentPage /></Need>} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);
