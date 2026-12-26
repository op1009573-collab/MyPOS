import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  ClipboardList,
  DollarSign,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch, getAuthMode, setInMemorySessionToken } from './lib/api.ts';
import { auth, logOutFirebase } from './lib/firebase.ts';
import type {
  AuthUser,
  EmployeeRecord,
  OrderRecord,
  PermissionRequestRecord,
  RoleSlug,
} from './types/index.ts';
import { LoginView } from './components/LoginView.tsx';
import { RoleOverviewView } from './components/modules/OverviewViews.tsx';
import { PosModule } from './components/modules/PosModule.tsx';
import { ProductsModule } from './components/modules/ProductsModule.tsx';
import { ReportsExpensesModule } from './components/modules/ReportsExpensesModule.tsx';
import { AdminRbacModule } from './components/modules/AdminRbacModule.tsx';
import { AccountModule } from './components/modules/AccountModule.tsx';

interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  section?: string;
  permissionGate?: string;
}

function buildNavForRole(user: AuthUser): NavItem[] {
  const role: RoleSlug = user.roleSlug;

  if (role === 'admin') {
    return [
      { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, section: 'Main' },
      { id: 'pos', label: 'POS Counter', icon: <ShoppingBag className="w-4 h-4" />, section: 'Main' },
      { id: 'orders', label: 'Orders', icon: <ClipboardList className="w-4 h-4" />, section: 'Main' },
      { id: 'sales', label: 'Sales', icon: <Receipt className="w-4 h-4" />, section: 'Main' },
      { id: 'products', label: 'Menu', icon: <UtensilsCrossed className="w-4 h-4" />, section: 'Main' },
      { id: 'expenses', label: 'Expenses', icon: <DollarSign className="w-4 h-4" />, section: 'Finance' },
      { id: 'reports', label: 'Reports', icon: <BarChart3 className="w-4 h-4" />, section: 'Finance' },
      { id: 'users', label: 'Staff & Accounts', icon: <Users className="w-4 h-4" />, section: 'Admin' },
      { id: 'permissions', label: 'Permissions', icon: <ShieldCheck className="w-4 h-4" />, section: 'Admin' },
      { id: 'approvals', label: 'Approvals', icon: <ShieldAlert className="w-4 h-4" />, section: 'Admin' },
      { id: 'logs', label: 'Activity Logs', icon: <History className="w-4 h-4" />, section: 'Admin' },
      { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" />, section: 'Admin' },
      { id: 'account', label: 'My Account', icon: <KeyRound className="w-4 h-4" />, section: 'Account' },
    ];
  }

  if (role === 'manager') {
    return [
      { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, section: 'Main' },
      { id: 'sales', label: 'Sales', icon: <Receipt className="w-4 h-4" />, section: 'Main' },
      { id: 'orders', label: 'Orders', icon: <ClipboardList className="w-4 h-4" />, section: 'Main' },
      { id: 'reports', label: 'Reports', icon: <BarChart3 className="w-4 h-4" />, section: 'Main' },
      { id: 'monitoring', label: 'Staff Directory', icon: <Users className="w-4 h-4" />, section: 'Main' },
      { id: 'pos', label: 'POS Counter', icon: <ShoppingBag className="w-4 h-4" />, section: 'Tools', permissionGate: 'process_sales' },
      { id: 'products', label: 'Menu & Prices', icon: <UtensilsCrossed className="w-4 h-4" />, section: 'Tools', permissionGate: 'manage_products' },
      { id: 'expenses', label: 'Expenses', icon: <DollarSign className="w-4 h-4" />, section: 'Tools', permissionGate: 'manage_expenses' },
      { id: 'users', label: 'Manage Staff', icon: <Users className="w-4 h-4" />, section: 'Tools', permissionGate: 'manage_employees' },
      { id: 'logs', label: 'Activity Logs', icon: <History className="w-4 h-4" />, section: 'Tools', permissionGate: 'view_activity_logs' },
      { id: 'requests', label: 'Access Requests', icon: <ShieldAlert className="w-4 h-4" />, section: 'Account' },
      { id: 'account', label: 'My Account', icon: <KeyRound className="w-4 h-4" />, section: 'Account' },
    ];
  }

  // Cashier
  return [
    { id: 'pos', label: 'POS Counter', icon: <ShoppingBag className="w-4 h-4" />, section: 'Counter' },
    { id: 'orders', label: 'Orders', icon: <ClipboardList className="w-4 h-4" />, section: 'Counter' },
    { id: 'sales', label: 'My Sales', icon: <Receipt className="w-4 h-4" />, section: 'Counter' },
    { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, section: 'Counter' },
    { id: 'requests', label: 'Access Requests', icon: <ShieldAlert className="w-4 h-4" />, section: 'Account' },
    { id: 'account', label: 'My Account', icon: <KeyRound className="w-4 h-4" />, section: 'Account' },
  ];
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingOrderToLoad, setPendingOrderToLoad] = useState<OrderRecord | null>(null);

  const [pendingApprovals, setPendingApprovals] = useState<PermissionRequestRecord[]>([]);
  const [pendingUsers, setPendingUsers] = useState<EmployeeRecord[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  const refreshUserAndAlerts = useCallback(async () => {
    try {
      const meRes = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      setUser(meRes.user);
      if (meRes.user.roleSlug === 'admin' || meRes.user.effectivePermissions['manage_permissions'] === 'yes') {
        const reqRes = await apiFetch<{ requests: PermissionRequestRecord[] }>('/api/permission-requests');
        setPendingApprovals(reqRes.requests.filter((r) => r.status === 'Pending'));
      } else {
        setPendingApprovals([]);
      }
      if (meRes.user.roleSlug === 'admin' || meRes.user.effectivePermissions['manage_employees'] === 'yes') {
        const usersRes = await apiFetch<{ users: EmployeeRecord[] }>('/api/users');
        setPendingUsers(usersRes.users.filter((u) => u.accountStatus === 'Pending'));
      } else {
        setPendingUsers([]);
      }
    } catch {
      // Ignore if session invalidated
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && !getAuthMode()) {
        try {
          const idToken = await fbUser.getIdToken();
          const res = await apiFetch<{ user: AuthUser }>('/api/auth/google', {
            method: 'POST',
            body: JSON.stringify({ idToken }),
          });
          setInMemorySessionToken(null, 'firebase');
          setUser(res.user);
          setActiveTab(res.user.roleSlug === 'cashier' ? 'pos' : 'overview');
        } catch {
          setInMemorySessionToken(null, null);
        }
      }
      setBootstrapping(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (user) {
      refreshUserAndAlerts();
    }
  }, [user?.id]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during sign-out
    }
    if (getAuthMode() === 'firebase') {
      await logOutFirebase();
    }
    setInMemorySessionToken(null, null);
    setUser(null);
    setPendingOrderToLoad(null);
    setActiveTab('overview');
    setNotifOpen(false);
  };

  const navItems = useMemo(() => (user ? buildNavForRole(user) : []), [user]);
  const activeNav = navItems.find((n) => n.id === activeTab) ?? navItems[0];

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Loading...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        onAuthenticated={(loggedInUser) => {
          setUser(loggedInUser);
          setActiveTab(loggedInUser.roleSlug === 'cashier' ? 'pos' : 'overview');
        }}
      />
    );
  }

  const sections = Array.from(new Set(navItems.map((n) => n.section ?? 'General')));

  const handleSendOrderToPos = (order: OrderRecord) => {
    setPendingOrderToLoad(order);
    setActiveTab('pos');
  };

  const renderContent = () => {
    switch (activeTab) {
      case 'overview':
        return <RoleOverviewView onNavigate={setActiveTab} />;
      case 'pos':
        return (
          <PosModule
            mode="pos"
            user={user}
            onPermissionRequested={refreshUserAndAlerts}
            onNavigate={setActiveTab}
            pendingOrderToLoad={pendingOrderToLoad}
            onClearPendingOrder={() => setPendingOrderToLoad(null)}
          />
        );
      case 'orders':
        return (
          <PosModule
            mode="orders"
            user={user}
            onPermissionRequested={refreshUserAndAlerts}
            onNavigate={setActiveTab}
            onSendOrderToPos={handleSendOrderToPos}
          />
        );
      case 'sales':
        return (
          <PosModule
            mode="sales"
            user={user}
            onPermissionRequested={refreshUserAndAlerts}
            onNavigate={setActiveTab}
          />
        );
      case 'products':
        return (
          <ProductsModule
            user={user}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'expenses':
        return (
          <ReportsExpensesModule
            mode="expenses"
            user={user}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'reports':
        return (
          <ReportsExpensesModule
            mode="reports"
            user={user}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'users':
        return (
          <AdminRbacModule
            mode="users"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'monitoring':
        return (
          <AdminRbacModule
            mode="monitoring"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'permissions':
        return (
          <AdminRbacModule
            mode="permissions"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'approvals':
        return (
          <AdminRbacModule
            mode="approvals"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'logs':
        return (
          <AdminRbacModule
            mode="logs"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'settings':
        return (
          <AdminRbacModule
            mode="settings"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
            onPermissionRequested={refreshUserAndAlerts}
          />
        );
      case 'requests':
        return (
          <AccountModule
            mode="requests"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
          />
        );
      case 'account':
        return (
          <AccountModule
            mode="account"
            user={user}
            onRefreshUser={refreshUserAndAlerts}
          />
        );
      default:
        return <RoleOverviewView onNavigate={setActiveTab} />;
    }
  };

  const alertCount = pendingApprovals.length + pendingUsers.length;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Clean Light Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 no-print ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-4 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
              <UtensilsCrossed className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm text-slate-900 truncate">
                No Choice Food Hub
              </div>
              <div className="text-[11px] text-slate-500 truncate">POS System</div>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {sections.map((section) => (
            <div key={section}>
              <div className="px-2.5 mb-1 text-[11px] font-semibold text-slate-400">
                {section}
              </div>
              <div className="space-y-0.5">
                {navItems
                  .filter((n) => (n.section ?? 'General') === section)
                  .map((item) => {
                    const isActive = activeTab === item.id;
                    const isLocked =
                      item.permissionGate &&
                      user.roleSlug !== 'admin' &&
                      user.effectivePermissions[item.permissionGate] !== 'yes';

                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                          refreshUserAndAlerts();
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors text-left ${
                          isActive
                            ? 'bg-orange-50 text-orange-700'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          {item.icon}
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'approvals' && pendingApprovals.length > 0 && (
                          <span className="text-xs font-mono font-bold text-orange-600 shrink-0">
                            {pendingApprovals.length}
                          </span>
                        )}
                        {item.id === 'users' && pendingUsers.length > 0 && (
                          <span className="text-xs font-mono font-bold text-orange-600 shrink-0">
                            {pendingUsers.length}
                          </span>
                        )}
                        {isLocked && <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3.5 border-t border-slate-200 text-xs">
          <div className="font-semibold text-slate-900 truncate">{user.fullName}</div>
          <div className="text-slate-500 truncate">{user.roleName}</div>
          <button
            onClick={handleLogout}
            className="mt-2.5 w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between gap-8 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-slate-700"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {activeNav?.label}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 relative">
            {user.roleSlug === 'admin' && (
              <button
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                aria-label="Pending Alerts"
              >
                <Bell className="w-4 h-4" />
                {alertCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {alertCount}
                  </span>
                )}
              </button>
            )}

            <button
              onClick={() => setActiveTab('account')}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
            >
              {user.fullName} · {user.roleName}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-3.5 z-50">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-semibold text-slate-900">Pending Approvals</span>
                  <button
                    onClick={() => setNotifOpen(false)}
                    className="text-xs text-slate-400 hover:text-slate-600"
                  >
                    Close
                  </button>
                </div>
                <div className="pt-2 space-y-2 max-h-64 overflow-y-auto text-xs">
                  {pendingUsers.map((pu) => (
                    <button
                      key={`user-${pu.id}`}
                      onClick={() => {
                        setActiveTab('users');
                        setNotifOpen(false);
                      }}
                      className="w-full text-left p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900"
                    >
                      <div className="font-semibold">New account: {pu.fullName}</div>
                      <div className="text-slate-500 truncate mt-0.5">{pu.roleName}</div>
                    </button>
                  ))}
                  {pendingApprovals.map((req) => (
                    <button
                      key={req.id}
                      onClick={() => {
                        setActiveTab('approvals');
                        setNotifOpen(false);
                      }}
                      className="w-full text-left p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900"
                    >
                      <div className="font-semibold">
                        {req.employeeName} requested {req.permissionName}
                      </div>
                      <div className="text-slate-500 truncate mt-0.5">{req.reason}</div>
                    </button>
                  ))}
                  {alertCount === 0 && (
                    <div className="py-4 text-center text-slate-500">Nothing pending right now.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-7 max-w-[1400px] w-full mx-auto">
          {renderContent()}
        </main>
      </div>
    </div>
  );
}
