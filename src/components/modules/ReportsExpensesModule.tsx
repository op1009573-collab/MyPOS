import React, { useEffect, useState } from 'react';
import { Bar, Doughnut } from 'react-chartjs-2';
import { Plus, Printer, Trash2, X } from 'lucide-react';
import { ApiError, apiFetch, formatPeso } from '../../lib/api.ts';
import type { AuthUser, ExpenseRecord } from '../../types/index.ts';
import { RestrictedGate } from '../ui/RestrictedGate.tsx';

interface ReportsExpensesModuleProps {
  mode: 'expenses' | 'reports';
  user: AuthUser;
  onPermissionRequested?: () => void;
}

interface FinancialReportData {
  summary: {
    dailySales: number;
    weeklySales: number;
    monthlySales: number;
    totalExpenses: number;
    estimatedNetIncome: number;
  };
  dailySeries: Array<{ date: string; total: number }>;
  expenseByCategory: Array<{ category: string; total: number }>;
  bestSellingProducts: Array<{
    productId: number;
    productName: string;
    unitsSold: number;
    revenue: string;
  }>;
  cashierPerformance: Array<{
    cashierName: string;
    transactionsCount: number;
    totalSales: string;
  }>;
}

export const ReportsExpensesModule: React.FC<ReportsExpensesModuleProps> = ({
  mode,
  user,
  onPermissionRequested,
}) => {
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [report, setReport] = useState<FinancialReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [restrictedError, setRestrictedError] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [category, setCategory] = useState('Ingredients & Supplies');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState('');
  const [saving, setSaving] = useState(false);

  const canManageExpenses =
    user.roleSlug === 'admin' || user.effectivePermissions['manage_expenses'] === 'yes';

  const loadData = async () => {
    setLoading(true);
    setRestrictedError(null);
    try {
      if (mode === 'expenses') {
        const res = await apiFetch<{ expenses: ExpenseRecord[] }>('/api/expenses');
        setExpenses(res.expenses);
      } else {
        const res = await apiFetch<FinancialReportData>('/api/reports/financial');
        setReport(res);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setRestrictedError({
          code: err.permissionCode ?? (mode === 'expenses' ? 'manage_expenses' : 'view_financial_reports'),
          message: err.message,
        });
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load data.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  if (restrictedError) {
    return (
      <RestrictedGate
        permissionCode={restrictedError.code}
        featureTitle={mode === 'expenses' ? 'Expense Management' : 'Financial Reports & Analytics'}
        description={restrictedError.message}
        onRequestSubmitted={onPermissionRequested}
      />
    );
  }

  const handleOpenExpenseModal = () => {
    if (!canManageExpenses) {
      setRestrictedError({
        code: 'manage_expenses',
        message: 'Recording or deleting business expenses requires System Administrator approval.',
      });
      return;
    }
    setModalOpen(true);
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          category,
          description,
          amount: Number(amount),
          expenseDate,
          referenceNo,
        }),
      });
      setModalOpen(false);
      setDescription('');
      setAmount('');
      setReferenceNo('');
      await loadData();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setModalOpen(false);
        setRestrictedError({
          code: err.permissionCode ?? 'manage_expenses',
          message: err.message,
        });
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to record expense.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (id: number) => {
    try {
      await apiFetch(`/api/expenses/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setRestrictedError({
          code: err.permissionCode ?? 'manage_expenses',
          message: err.message,
        });
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to delete expense.');
      }
    }
  };

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  // EXPENSES VIEW
  if (mode === 'expenses') {
    const totalExpenses = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 font-display">Expenses</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Keep track of daily business spending.
            </p>
          </div>
          <button
            onClick={handleOpenExpenseModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium"
          >
            <Plus className="w-4 h-4" />
            Add Expense
          </button>
        </div>

        {!canManageExpenses && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-900">
            View-only mode. Adding or deleting expenses requires administrator approval.
          </div>
        )}

        {errorMsg && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between">
          <span className="text-sm font-medium text-slate-600">Total Recorded Expenses</span>
          <span className="text-2xl font-bold font-display font-mono tabular-nums text-slate-900">
            {formatPeso(totalExpenses)}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Date & Ref</th>
                  <th className="px-5 py-3 font-medium">Category</th>
                  <th className="px-5 py-3 font-medium">Description</th>
                  <th className="px-5 py-3 font-medium">Recorded By</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                      {exp.expenseDate}
                      <span className="block text-slate-400">{exp.referenceNo}</span>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-slate-900">{exp.category}</td>
                    <td className="px-5 py-3.5 text-slate-600">{exp.description}</td>
                    <td className="px-5 py-3.5 text-slate-600">{exp.recordedByName}</td>
                    <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatPeso(exp.amount)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        onClick={() => handleDeleteExpense(exp.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {modalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Record Business Expense
                </h2>
                <button onClick={() => setModalOpen(false)} className="text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleCreateExpense} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Ingredients & Supplies">Ingredients & Supplies</option>
                    <option value="Utilities">Utilities</option>
                    <option value="Rent & Maintenance">Rent & Maintenance</option>
                    <option value="Staff & Payroll">Staff & Payroll</option>
                    <option value="Packaging">Packaging</option>
                    <option value="Miscellaneous">Miscellaneous</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Purchase Description
                  </label>
                  <input
                    type="text"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Amount (₱)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                    <input
                      type="date"
                      required
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Reference / Receipt # (Optional)
                  </label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                  >
                    {saving ? 'Saving...' : 'Save Expense'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // FINANCIAL REPORTS VIEW
  if (!report) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 font-display">Financial Reports</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Sales summary, expenses, and estimated net income.
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium"
        >
          <Printer className="w-4 h-4" />
          Print Report
        </button>
      </div>

      <div className="print-area space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Daily Sales</div>
            <div className="text-xl font-bold font-display tabular-nums text-slate-900 mt-1">
              {formatPeso(report.summary.dailySales)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Weekly Sales</div>
            <div className="text-xl font-bold font-display tabular-nums text-slate-900 mt-1">
              {formatPeso(report.summary.weeklySales)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">30-Day Sales</div>
            <div className="text-xl font-bold font-display tabular-nums text-emerald-700 mt-1">
              {formatPeso(report.summary.monthlySales)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Expenses</div>
            <div className="text-xl font-bold font-display tabular-nums text-amber-700 mt-1">
              {formatPeso(report.summary.totalExpenses)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Estimated Net Income</div>
            <div
              className={`text-xl font-bold font-display tabular-nums mt-1 ${
                report.summary.estimatedNetIncome >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatPeso(report.summary.estimatedNetIncome)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 font-display mb-4">
              Daily Sales Performance (Last 7 Days)
            </h2>
            <div className="h-64">
              <Bar
                data={{
                  labels: report.dailySeries.map((d) => d.date),
                  datasets: [
                    {
                      label: 'Sales (₱)',
                      data: report.dailySeries.map((d) => d.total),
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
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 font-display mb-4">
              Expenses by Category
            </h2>
            <div className="h-64">
              {report.expenseByCategory.length > 0 ? (
                <Doughnut
                  data={{
                    labels: report.expenseByCategory.map((e) => e.category),
                    datasets: [
                      {
                        data: report.expenseByCategory.map((e) => e.total),
                        backgroundColor: [
                          '#EA580C',
                          '#D97706',
                          '#0F172A',
                          '#16A34A',
                          '#475569',
                          '#94A3B8',
                        ],
                      },
                    ],
                  }}
                  options={{ responsive: true, maintainAspectRatio: false }}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  No expenses recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900 font-display">
                Best-Selling Menu Items
              </h2>
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Product</th>
                  <th className="px-5 py-3 font-medium text-right">Units Sold</th>
                  <th className="px-5 py-3 font-medium text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.bestSellingProducts.map((p) => (
                  <tr key={p.productId}>
                    <td className="px-5 py-3 font-medium text-slate-900">{p.productName}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">{p.unitsSold}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-emerald-700">
                      {formatPeso(p.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900 font-display">
                Staff Sales Activity
              </h2>
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Employee</th>
                  <th className="px-5 py-3 font-medium text-right">Transactions</th>
                  <th className="px-5 py-3 font-medium text-right">Total Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.cashierPerformance.map((c) => (
                  <tr key={c.cashierName}>
                    <td className="px-5 py-3 font-medium text-slate-900">{c.cashierName}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">
                      {c.transactionsCount}
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatPeso(c.totalSales)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
