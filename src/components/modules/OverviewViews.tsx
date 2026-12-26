import React, { useEffect, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Receipt,
  ShoppingBag,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatPeso } from '../../lib/api.ts';
import type { ActivityLogRecord, OrderRecord, SaleRecord } from '../../types/index.ts';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

interface OverviewProps {
  onNavigate: (tab: string) => void;
}

interface AdminDashboardData {
  role: 'admin';
  kpis: {
    todaySales: number;
    todayTransactionsCount: number;
    totalSales: number;
    totalExpenses: number;
    estimatedNetIncome: number;
    totalEmployees: number;
    pendingAccountsCount: number;
    totalProducts: number;
    activeOrdersCount: number;
    pendingRequestsCount: number;
  };
  bestSelling: Array<{ productName: string; unitsSold: number; revenue: string }>;
  recentSales: Array<{
    id: number;
    receiptNumber: string;
    customerName: string;
    paymentMethod: string;
    totalAmount: string;
    createdAt: string;
    cashierName: string;
  }>;
  recentActivities: ActivityLogRecord[];
}

interface ManagerDashboardData {
  role: 'manager';
  kpis: {
    dailySales: number;
    weeklySales: number;
    monthlySales: number;
    totalSales: number;
    totalExpenses: number;
    estimatedNetIncome: number;
    todayTransactionsCount: number;
    activeOrdersCount: number;
    pendingMyRequests: number;
  };
  bestSelling: Array<{ productName: string; unitsSold: number; revenue: string }>;
  recentTransactions: Array<{
    id: number;
    receiptNumber: string;
    customerName: string;
    paymentMethod: string;
    totalAmount: string;
    createdAt: string;
    cashierName: string;
  }>;
  employeeSummary: Array<{
    id: number;
    fullName: string;
    roleName: string;
    accountStatus: string;
    isActive: boolean;
    lastLoginAt: string | null;
  }>;
}

interface CashierDashboardData {
  role: 'cashier';
  kpis: {
    todayTransactionsCount: number;
    todayPersonalSales: number;
    totalPersonalSales: number;
    completedOrdersCount: number;
    activeOrdersCount: number;
  };
  activeOrders: OrderRecord[];
  recentSales: SaleRecord[];
}

type DashboardData = AdminDashboardData | ManagerDashboardData | CashierDashboardData;

export const RoleOverviewView: React.FC<OverviewProps> = ({ onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [financialChart, setFinancialChart] = useState<{
    dailySeries: Array<{ date: string; total: number }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        const res = await apiFetch<DashboardData>('/api/dashboard/overview');
        if (!active) return;
        setData(res);
        if (res.role === 'admin' || res.role === 'manager') {
          try {
            const rep = await apiFetch<{ dailySeries: Array<{ date: string; total: number }> }>(
              '/api/reports/financial',
            );
            if (active) setFinancialChart(rep);
          } catch {
            // Optional if permission revoked
          }
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-sm text-red-800">
        {error ?? 'Dashboard data unavailable.'}
      </div>
    );
  }

  // 1. SYSTEM ADMINISTRATOR DASHBOARD
  if (data.role === 'admin') {
    const k = data.kpis;
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 font-display">Dashboard</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {k.totalEmployees} staff · {k.totalProducts} menu items · {k.activeOrdersCount} active orders
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {k.pendingRequestsCount > 0 && (
              <button
                onClick={() => onNavigate('approvals')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-semibold whitespace-nowrap"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {k.pendingRequestsCount} Pending Requests
              </button>
            )}
            <button
              onClick={() => onNavigate('pos')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4" />
              Open POS
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Today's Sales"
            value={formatPeso(k.todaySales)}
            subtext={`${k.todayTransactionsCount} receipts today`}
            icon={<Receipt className="w-4 h-4 text-emerald-600" />}
          />
          <StatCard
            label="Total Sales"
            value={formatPeso(k.totalSales)}
            subtext="All completed POS sales"
            icon={<TrendingUp className="w-4 h-4 text-slate-600" />}
          />
          <StatCard
            label="Total Expenses"
            value={formatPeso(k.totalExpenses)}
            subtext="Recorded expenses"
            icon={<DollarSign className="w-4 h-4 text-amber-600" />}
          />
          <StatCard
            label="Net Income"
            value={formatPeso(k.estimatedNetIncome)}
            subtext="Sales minus expenses"
            valueTone={k.estimatedNetIncome >= 0 ? 'text-emerald-700' : 'text-red-700'}
            icon={<CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-900 font-display">
                Last 7 Days Sales
              </h2>
              <button
                onClick={() => onNavigate('reports')}
                className="text-xs font-medium text-orange-700 hover:text-orange-800 inline-flex items-center gap-1"
              >
                Reports <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-56">
              {financialChart ? (
                <Line
                  data={{
                    labels: financialChart.dailySeries.map((d) => d.date.slice(5)),
                    datasets: [
                      {
                        label: 'Sales (₱)',
                        data: financialChart.dailySeries.map((d) => d.total),
                        borderColor: '#EA580C',
                        backgroundColor: 'rgba(234, 88, 12, 0.08)',
                        fill: true,
                        tension: 0.3,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true } },
                  }}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  No chart data yet.
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 font-display">
                Top Menu Items
              </h2>
              <button
                onClick={() => onNavigate('products')}
                className="text-xs font-medium text-orange-700 hover:text-orange-800"
              >
                Manage Menu
              </button>
            </div>
            {data.bestSelling.length === 0 ? (
              <p className="text-xs text-slate-500 py-10 text-center">No sales yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.bestSelling.map((item, idx) => (
                  <div key={item.productName} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {idx + 1}. {item.productName}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {item.unitsSold} sold
                      </div>
                    </div>
                    <div className="text-sm font-semibold font-mono tabular-nums text-emerald-700 shrink-0">
                      {formatPeso(item.revenue)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 font-display">Recent Receipts</h2>
              <button
                onClick={() => onNavigate('sales')}
                className="text-xs font-medium text-orange-700 hover:text-orange-800"
              >
                View All
              </button>
            </div>
            {data.recentSales.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">No sales recorded yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentSales.map((tx) => (
                  <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 font-mono">
                        {tx.receiptNumber}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {tx.customerName} · {tx.paymentMethod}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold font-mono tabular-nums text-emerald-700">
                        {formatPeso(tx.totalAmount)}
                      </div>
                      <div className="text-[11px] text-slate-400">{formatDateTime(tx.createdAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 font-display">Recent Activity</h2>
              <button
                onClick={() => onNavigate('logs')}
                className="text-xs font-medium text-orange-700 hover:text-orange-800"
              >
                All Logs
              </button>
            </div>
            {data.recentActivities.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">No activity yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentActivities.slice(0, 6).map((log) => (
                  <div key={log.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {log.actorName} · {log.module}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{log.details}</div>
                    </div>
                    <div className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                      {formatDateTime(log.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. MANAGER DASHBOARD
  if (data.role === 'manager') {
    const k = data.kpis;
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 font-display">Business Overview</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {k.todayTransactionsCount} receipts today · {k.activeOrdersCount} active orders
            </p>
          </div>
          <button
            onClick={() => onNavigate('requests')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-orange-600" />
            Access Requests ({k.pendingMyRequests} pending)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Today's Sales"
            value={formatPeso(k.dailySales)}
            subtext={`${k.todayTransactionsCount} receipts`}
            icon={<TrendingUp className="w-4 h-4 text-emerald-600" />}
          />
          <StatCard
            label="7-Day Sales"
            value={formatPeso(k.weeklySales)}
            subtext="Last 7 days"
            icon={<TrendingUp className="w-4 h-4 text-orange-600" />}
          />
          <StatCard
            label="Total Expenses"
            value={formatPeso(k.totalExpenses)}
            subtext="Recorded expenses"
            icon={<DollarSign className="w-4 h-4 text-amber-600" />}
          />
          <StatCard
            label="Net Income"
            value={formatPeso(k.estimatedNetIncome)}
            subtext="Sales minus expenses"
            valueTone={k.estimatedNetIncome >= 0 ? 'text-emerald-700' : 'text-red-700'}
            icon={<CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 font-display mb-3">
              7-Day Sales Trend
            </h2>
            <div className="h-56">
              {financialChart ? (
                <Bar
                  data={{
                    labels: financialChart.dailySeries.map((d) => d.date.slice(5)),
                    datasets: [
                      {
                        label: 'Revenue (₱)',
                        data: financialChart.dailySeries.map((d) => d.total),
                        backgroundColor: '#EA580C',
                        borderRadius: 6,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true } },
                  }}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Sales trend unavailable.
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 font-display">Top Menu Items</h2>
              <button
                onClick={() => onNavigate('sales')}
                className="text-xs font-medium text-orange-700 hover:text-orange-800"
              >
                All Sales
              </button>
            </div>
            {data.bestSelling.length === 0 ? (
              <p className="text-xs text-slate-500 py-10 text-center">No sales recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.bestSelling.map((p, idx) => (
                  <div key={p.productName} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {idx + 1}. {p.productName}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">{p.unitsSold} sold</div>
                    </div>
                    <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                      {formatPeso(p.revenue)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 font-display">Recent Receipts</h2>
              <button
                onClick={() => onNavigate('sales')}
                className="text-xs font-medium text-orange-700 hover:text-orange-800"
              >
                View All
              </button>
            </div>
            {data.recentTransactions.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No sales yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentTransactions.slice(0, 6).map((tx) => (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 font-mono">
                        {tx.receiptNumber}
                      </div>
                      <div className="text-xs text-slate-500">
                        {tx.customerName} · {tx.paymentMethod}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold font-mono tabular-nums text-emerald-700">
                        {formatPeso(tx.totalAmount)}
                      </div>
                      <div className="text-[11px] text-slate-400">{formatDateTime(tx.createdAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 font-display">Staff</h2>
              <button
                onClick={() => onNavigate('monitoring')}
                className="text-xs font-medium text-orange-700 hover:text-orange-800"
              >
                Directory
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {data.employeeSummary.map((emp) => (
                <div key={emp.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900">{emp.fullName}</div>
                    <div className="text-xs text-slate-500">{emp.roleName}</div>
                  </div>
                  <div className="text-right text-xs">
                    <span
                      className={
                        emp.accountStatus === 'Active' && emp.isActive
                          ? 'text-emerald-700 font-medium'
                          : emp.accountStatus === 'Pending'
                            ? 'text-amber-700 font-medium'
                            : 'text-red-700 font-medium'
                      }
                    >
                      {emp.accountStatus}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. CASHIER DASHBOARD
  const k = data.kpis;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 font-display">Cashier Dashboard</h1>
          <p className="text-xs text-slate-500 mt-0.5">Summary of your counter shift today.</p>
        </div>
        <button
          onClick={() => onNavigate('pos')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold whitespace-nowrap"
        >
          <ShoppingBag className="w-4 h-4" />
          Open POS
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Today's Receipts"
          value={String(k.todayTransactionsCount)}
          subtext="Processed today"
          icon={<ClipboardList className="w-4 h-4 text-orange-600" />}
        />
        <StatCard
          label="Today's Sales"
          value={formatPeso(k.todayPersonalSales)}
          subtext={`Total: ${formatPeso(k.totalPersonalSales)}`}
          valueTone="text-emerald-700"
          icon={<TrendingUp className="w-4 h-4 text-emerald-600" />}
        />
        <StatCard
          label="Completed Orders"
          value={String(k.completedOrdersCount)}
          subtext="Finished orders"
          icon={<CheckCircle2 className="w-4 h-4 text-emerald-600" />}
        />
        <StatCard
          label="Pending Orders"
          value={String(k.activeOrdersCount)}
          subtext="Waiting for checkout"
          valueTone={k.activeOrdersCount > 0 ? 'text-amber-700' : 'text-slate-900'}
          icon={<ShoppingBag className="w-4 h-4 text-amber-600" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 font-display">Pending Orders</h2>
            <button
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-orange-700 hover:text-orange-800"
            >
              Manage
            </button>
          </div>
          {data.activeOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No pending orders.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.activeOrders.map((ord) => (
                <div key={ord.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 font-mono">
                      {ord.orderNumber}
                    </div>
                    <div className="text-xs text-slate-500">
                      {ord.customerName} · {ord.orderType}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                      {formatPeso(ord.totalAmount)}
                    </div>
                    <div className="text-[11px] font-medium text-amber-700">{ord.status}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 font-display">Recent Receipts</h2>
            <button
              onClick={() => onNavigate('sales')}
              className="text-xs font-medium text-orange-700 hover:text-orange-800"
            >
              View All
            </button>
          </div>
          {data.recentSales.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No sales today.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentSales.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 font-mono">
                      {s.receiptNumber}
                    </div>
                    <div className="text-xs text-slate-500">
                      {s.customerName} · {s.paymentMethod}
                    </div>
                  </div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-emerald-700">
                    {formatPeso(s.totalAmount)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface StatCardProps {
  label: string;
  value: string;
  subtext: string;
  icon: React.ReactNode;
  valueTone?: string;
}

const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subtext,
  icon,
  valueTone = 'text-slate-900',
}) => (
  <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-2">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      {icon}
    </div>
    <div>
      <div className={`text-xl font-bold font-display tabular-nums ${valueTone}`}>{value}</div>
      <div className="text-[11px] text-slate-500 mt-0.5">{subtext}</div>
    </div>
  </div>
);
