import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Download,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { ApiError, apiFetch, formatDateTime, formatPeso } from '../../lib/api.ts';
import { downloadReceiptPng } from '../../lib/receipt.ts';
import type {
  AuthUser,
  OrderRecord,
  ProductCategory,
  ProductRecord,
  SaleRecord,
} from '../../types/index.ts';
import { RestrictedGate } from '../ui/RestrictedGate.tsx';

interface PosModuleProps {
  mode: 'pos' | 'orders' | 'sales';
  user: AuthUser;
  onPermissionRequested?: () => void;
  onNavigate?: (tab: string) => void;
  pendingOrderToLoad?: OrderRecord | null;
  onClearPendingOrder?: () => void;
  onSendOrderToPos?: (order: OrderRecord) => void;
}

interface CartItem {
  product: ProductRecord;
  quantity: number;
}

export const PosModule: React.FC<PosModuleProps> = ({
  mode,
  user,
  onPermissionRequested,
  onNavigate,
  pendingOrderToLoad,
  onClearPendingOrder,
  onSendOrderToPos,
}) => {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [personalOnly, setPersonalOnly] = useState(false);
  const [settings, setSettings] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [restrictedError, setRestrictedError] = useState<{
    code: string;
    message: string;
  } | null>(null);

  // POS Terminal State
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('Walk-in');
  const [orderType, setOrderType] = useState<'Dine-In' | 'Take-Out' | 'Delivery'>('Dine-In');
  const [tableNumber, setTableNumber] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'GCash' | 'Card'>('Cash');
  const [discount, setDiscount] = useState('0');
  const [amountTendered, setAmountTendered] = useState('');
  const [activeCheckoutOrderId, setActiveCheckoutOrderId] = useState<number | null>(null);
  const [activeOrderNumber, setActiveOrderNumber] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Receipt Modal
  const [receiptSale, setReceiptSale] = useState<SaleRecord | null>(null);

  // Search filters for Orders & Sales History
  const [historySearch, setHistorySearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');

  const canProcessSales =
    user.roleSlug === 'admin' || user.effectivePermissions['process_sales'] === 'yes';

  const loadData = async () => {
    setLoading(true);
    setRestrictedError(null);
    try {
      const [prodRes, catRes, settingsRes] = await Promise.all([
        apiFetch<{ products: ProductRecord[] }>('/api/products'),
        apiFetch<{ categories: ProductCategory[] }>('/api/categories'),
        apiFetch<{ settings: Record<string, string> }>('/api/settings'),
      ]);
      setProducts(prodRes.products);
      setCategories(catRes.categories);
      setSettings(settingsRes.settings);

      if (mode === 'pos' || mode === 'orders') {
        try {
          const ordRes = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
          setOrders(ordRes.orders);
        } catch {
          if (mode === 'orders') throw new Error('Unable to load orders.');
        }
      }

      if (mode === 'sales') {
        const salesRes = await apiFetch<{ sales: SaleRecord[]; personalOnly: boolean }>('/api/sales');
        setSales(salesRes.sales);
        setPersonalOnly(salesRes.personalOnly);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setRestrictedError({
          code: err.permissionCode ?? 'process_sales',
          message: err.message,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  const handleLoadOrderToPos = (order: OrderRecord) => {
    const mappedCart: CartItem[] = [];
    for (const item of order.items) {
      const prod = products.find((p) => p.id === item.productId);
      if (prod) mappedCart.push({ product: prod, quantity: item.quantity });
    }
    if (mappedCart.length === 0) {
      setFeedback({
        type: 'err',
        text: `Menu items from ${order.orderNumber} are no longer available.`,
      });
      return;
    }
    setCart(mappedCart);
    setCustomerName(order.customerName);
    setOrderType((order.orderType as 'Dine-In' | 'Take-Out' | 'Delivery') || 'Dine-In');
    setTableNumber(order.tableNumber);
    setOrderNotes(order.notes ?? '');
    setDiscount(order.discount);
    setActiveCheckoutOrderId(order.id);
    setActiveOrderNumber(order.orderNumber);
    setFeedback({
      type: 'ok',
      text: `Loaded ${order.orderNumber} into cart.`,
    });
  };

  useEffect(() => {
    if (mode === 'pos' && pendingOrderToLoad && !loading && products.length > 0) {
      handleLoadOrderToPos(pendingOrderToLoad);
      onClearPendingOrder?.();
    }
  }, [mode, pendingOrderToLoad, loading, products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (!p.isAvailable) return false;
      const matchesCat =
        selectedCategory === 'all' || String(p.categoryId) === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  const activeQueueOrders = useMemo(
    () => orders.filter((o) => o.status === 'Pending' || o.status === 'Preparing'),
    [orders],
  );

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + Number(item.product.price) * item.quantity, 0),
    [cart],
  );
  const discountNum = Math.max(0, Number(discount) || 0);
  const totalAmount = Math.max(0, subtotal - discountNum);
  const tenderedNum = paymentMethod === 'Cash' ? Number(amountTendered) || 0 : totalAmount;
  const changeAmount = paymentMethod === 'Cash' ? Math.max(0, tenderedNum - totalAmount) : 0;

  const addToCart = (product: ProductRecord) => {
    setFeedback(null);
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateCartQty = (productId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, quantity: item.quantity + delta }
            : item,
        )
        .filter((item) => item.quantity > 0),
    );
  };

  const resetCartForm = () => {
    setCart([]);
    setAmountTendered('');
    setDiscount('0');
    setTableNumber('');
    setOrderNotes('');
    setCustomerName('Walk-in');
    setActiveCheckoutOrderId(null);
    setActiveOrderNumber(null);
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0) return;
    setFeedback(null);
    setProcessing(true);
    try {
      const res = await apiFetch<{ sale: SaleRecord }>('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          customerName: customerName.trim() || 'Walk-in Customer',
          orderType,
          tableNumber,
          paymentMethod,
          notes: orderNotes,
          discount: discountNum,
          amountTendered: tenderedNum,
          orderId: activeCheckoutOrderId,
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        }),
      });
      setReceiptSale(res.sale);
      resetCartForm();
      setFeedback({
        type: 'ok',
        text:
          res.sale.paymentMethod === 'Cash'
            ? `Sale complete (${res.sale.receiptNumber}) · Change: ${formatPeso(res.sale.changeAmount)}`
            : `Sale complete (${res.sale.receiptNumber}) · Paid via ${res.sale.paymentMethod}`,
      });
      try {
        const ordRes = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
        setOrders(ordRes.orders);
      } catch {
        // Ignore
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setRestrictedError({
          code: err.permissionCode ?? 'process_sales',
          message: err.message,
        });
      } else {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Checkout failed.',
        });
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleSavePendingOrder = async () => {
    if (cart.length === 0) return;
    setFeedback(null);
    setProcessing(true);
    try {
      const res = await apiFetch<{ order: OrderRecord }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerName: customerName.trim() || 'Walk-in Customer',
          orderType,
          tableNumber,
          notes: orderNotes,
          discount: discountNum,
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        }),
      });
      resetCartForm();
      setFeedback({
        type: 'ok',
        text: `Order ${res.order.orderNumber} saved as Pending.`,
      });
      try {
        const ordRes = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
        setOrders(ordRes.orders);
      } catch {
        // Ignore
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save order.',
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleUpdateOrderStatus = async (orderId: number, status: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update status.',
      });
    }
  };

  if (mode === 'pos' && !canProcessSales) {
    return (
      <RestrictedGate
        permissionCode="process_sales"
        featureTitle="POS Counter"
        description="Your current role cannot process POS sales. You can request access from the administrator below."
        onRequestSubmitted={onPermissionRequested}
      />
    );
  }

  if (restrictedError) {
    return (
      <RestrictedGate
        permissionCode={restrictedError.code}
        featureTitle="Restricted Access"
        description={restrictedError.message}
        onRequestSubmitted={onPermissionRequested}
      />
    );
  }

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  // ORDERS LIST VIEW
  if (mode === 'orders') {
    const filteredOrders = orders.filter((o) => {
      const matchesStatus = orderStatusFilter === 'all' || o.status === orderStatusFilter;
      const q = historySearch.trim().toLowerCase();
      const matchesSearch =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 font-display">Customer Orders</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Update order status or send pending orders to POS checkout.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search order..."
                className="pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {['all', 'Pending', 'Preparing', 'Completed', 'Cancelled'].map((st) => (
                <button
                  key={st}
                  onClick={() => setOrderStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    orderStatusFilter === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'all' ? 'All' : st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Items</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      No orders found.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                        {ord.orderNumber}
                        <span className="block font-sans font-normal text-slate-400 mt-0.5">
                          {formatDateTime(ord.createdAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{ord.customerName}</div>
                        <div className="text-xs text-slate-500">
                          {ord.orderType}
                          {ord.tableNumber ? ` · Table ${ord.tableNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {ord.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatPeso(ord.totalAmount)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-semibold ${
                            ord.status === 'Completed'
                              ? 'text-emerald-700'
                              : ord.status === 'Cancelled'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        {canProcessSales && (ord.status === 'Pending' || ord.status === 'Preparing') && (
                          <>
                            {onSendOrderToPos && (
                              <button
                                onClick={() => onSendOrderToPos(ord)}
                                className="px-2.5 py-1 text-xs font-semibold rounded bg-orange-600 hover:bg-orange-700 text-white"
                              >
                                Pay in POS
                              </button>
                            )}
                            {ord.status === 'Pending' && (
                              <button
                                onClick={() => handleUpdateOrderStatus(ord.id, 'Preparing')}
                                className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 hover:bg-slate-100 text-slate-700"
                              >
                                Preparing
                              </button>
                            )}
                            <button
                              onClick={() => handleUpdateOrderStatus(ord.id, 'Completed')}
                              className="px-2.5 py-1 text-xs font-medium rounded border border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                            >
                              Complete
                            </button>
                            <button
                              onClick={() => handleUpdateOrderStatus(ord.id, 'Cancelled')}
                              className="px-2.5 py-1 text-xs font-medium rounded border border-red-200 text-red-700 hover:bg-red-50"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // SALES HISTORY VIEW
  if (mode === 'sales') {
    const filteredSales = sales.filter((s) => {
      const q = historySearch.trim().toLowerCase();
      return (
        !q ||
        s.receiptNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.cashierName.toLowerCase().includes(q) ||
        s.paymentMethod.toLowerCase().includes(q)
      );
    });
    const filteredTotal = filteredSales.reduce((acc, s) => acc + Number(s.totalAmount), 0);

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 font-display">
              {personalOnly ? 'My Sales' : 'Sales History'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {filteredSales.length} receipts · Total {formatPeso(filteredTotal)}
            </p>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search receipt or customer..."
              className="pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-medium">Receipt #</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Cashier</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Items</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                  <th className="px-4 py-3 font-medium text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      No sales recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredSales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                        {s.receiptNumber}
                        <span className="block font-sans font-normal text-slate-400 mt-0.5">
                          {formatDateTime(s.createdAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-900 font-medium">{s.customerName}</td>
                      <td className="px-4 py-3 text-slate-600">{s.cashierName}</td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700">
                        {s.paymentMethod}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {s.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-emerald-700">
                        {formatPeso(s.totalAmount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => setReceiptSale(s)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {receiptSale && (
          <ReceiptModal
            sale={receiptSale}
            settings={settings}
            onClose={() => setReceiptSale(null)}
          />
        )}
      </div>
    );
  }

  // MAIN POS COUNTER VIEW
  return (
    <div className="space-y-4">
      {activeQueueOrders.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-3 overflow-x-auto">
          <span className="text-xs font-semibold text-slate-700 shrink-0">
            Pending Orders ({activeQueueOrders.length}):
          </span>
          {activeQueueOrders.map((ord) => (
            <button
              key={ord.id}
              type="button"
              onClick={() => handleLoadOrderToPos(ord)}
              className={`shrink-0 px-3 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                activeCheckoutOrderId === ord.id
                  ? 'border-orange-500 bg-orange-50 text-orange-900 font-semibold'
                  : 'border-slate-200 bg-slate-50 hover:border-orange-400 text-slate-700'
              }`}
            >
              {ord.orderNumber} · {ord.customerName} · {formatPeso(ord.totalAmount)}
            </button>
          ))}
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Menu Selection */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  selectedCategory === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(String(cat.id))}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                    selectedCategory === String(cat.id)
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search menu..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <Utensils className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-800">
                {products.length === 0 ? 'No menu items yet' : 'No matching items'}
              </div>
              <p className="text-xs text-slate-500">
                {products.length === 0
                  ? 'Add products in Menu first to start taking orders.'
                  : 'Try another category or clear your search.'}
              </p>
              {products.length === 0 &&
                onNavigate &&
                (user.roleSlug === 'admin' || user.effectivePermissions['manage_products'] === 'yes') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('products')}
                    className="mt-2 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                  >
                    Open Menu
                  </button>
                )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((product) => {
                const inCartQty = cart.find((c) => c.product.id === product.id)?.quantity ?? 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => addToCart(product)}
                    className={`text-left bg-white border rounded-xl overflow-hidden transition-colors flex flex-col justify-between ${
                      inCartQty > 0
                        ? 'border-orange-500 ring-1 ring-orange-500/30'
                        : 'border-slate-200 hover:border-orange-400'
                    }`}
                  >
                    {product.imageUrl ? (
                      <div className="aspect-[4/3] w-full bg-slate-100 overflow-hidden">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : null}
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 w-full">
                      <div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {product.categoryName}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 mt-0.5 line-clamp-2">
                          {product.name}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className="text-sm font-bold font-mono tabular-nums text-orange-700">
                          {formatPeso(product.price)}
                        </span>
                        {inCartQty > 0 ? (
                          <span className="text-xs font-mono font-bold text-orange-700">
                            x{inCartQty}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">+ Add</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Simple Cart & Payment */}
        <div className="lg:col-span-5 xl:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-4 sticky top-4">
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-orange-600" />
              <h2 className="text-sm font-bold text-slate-900 font-display">
                {activeOrderNumber ? `Order ${activeOrderNumber}` : 'Current Order'}
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={resetCartForm}
                className="text-xs text-red-600 hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          {/* Order Type */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
            {(['Dine-In', 'Take-Out', 'Delivery'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setOrderType(type)}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  orderType === type
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {type}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer name"
              aria-label="Customer name"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
            {orderType === 'Dine-In' ? (
              <input
                type="text"
                value={tableNumber}
                onChange={(e) => setTableNumber(e.target.value)}
                placeholder="Table # (optional)"
                aria-label="Table number"
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            ) : (
              <input
                type="text"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Note (optional)"
                aria-label="Order note"
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            )}
          </div>

          {/* Cart Items */}
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border-y border-slate-100">
            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Click items on the left to add them to the order.
              </div>
            ) : (
              cart.map((item) => (
                <div key={item.product.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {item.product.name}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {formatPeso(Number(item.product.price) * item.quantity)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.product.id, -1)}
                      className="w-7 h-7 rounded border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center text-xs font-mono font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.product.id, 1)}
                      className="w-7 h-7 rounded border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.product.id, -item.quantity)}
                      className="w-7 h-7 rounded text-red-500 hover:bg-red-50 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Summary */}
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatPeso(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>Discount (₱)</span>
              <input
                type="number"
                min="0"
                step="1"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-20 text-right px-2 py-1 text-xs font-mono border border-slate-300 rounded"
              />
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
              <span>Total</span>
              <span className="font-mono tabular-nums text-orange-700">
                {formatPeso(totalAmount)}
              </span>
            </div>
          </div>

          {/* Payment */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'Cash', icon: <Banknote className="w-3.5 h-3.5" /> },
                  { id: 'GCash', icon: <Smartphone className="w-3.5 h-3.5" /> },
                  { id: 'Card', icon: <CreditCard className="w-3.5 h-3.5" /> },
                ] as const
              ).map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-semibold transition-colors ${
                    paymentMethod === pm.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pm.icon}
                  {pm.id}
                </button>
              ))}
            </div>

            {paymentMethod === 'Cash' && (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amountTendered}
                    onChange={(e) => setAmountTendered(e.target.value)}
                    placeholder="Cash received (₱)"
                    className="flex-1 px-3 py-2 text-sm font-mono font-semibold border border-slate-300 rounded-lg"
                  />
                  {totalAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmountTendered(totalAmount.toFixed(2))}
                      className="px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-800 whitespace-nowrap"
                    >
                      Exact
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[50, 100, 200, 500, 1000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAmountTendered(String(amt))}
                      className="px-2.5 py-1 text-xs font-mono bg-slate-100 hover:bg-slate-200 rounded text-slate-700"
                    >
                      ₱{amt}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between items-center text-sm pt-1">
                  <span className="text-slate-600">Change</span>
                  <span className="font-mono font-bold tabular-nums text-emerald-700">
                    {tenderedNum >= totalAmount ? formatPeso(changeAmount) : '—'}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={
                processing ||
                cart.length === 0 ||
                (paymentMethod === 'Cash' && tenderedNum < totalAmount)
              }
              onClick={handleCompleteSale}
              className="w-full py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
            >
              {processing ? 'Processing...' : `Complete ${paymentMethod} Sale`}
            </button>
            {!activeCheckoutOrderId && (
              <button
                type="button"
                disabled={processing || cart.length === 0}
                onClick={handleSavePendingOrder}
                className="w-full py-2 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-medium text-xs transition-colors"
              >
                Save as Pending Order
              </button>
            )}
          </div>
        </div>
      </div>

      {receiptSale && (
        <ReceiptModal
          sale={receiptSale}
          settings={settings}
          closeLabel={mode === 'pos' ? 'New Order' : 'Close'}
          onClose={() => setReceiptSale(null)}
        />
      )}
    </div>
  );
};

interface ReceiptModalProps {
  sale: SaleRecord;
  settings: Record<string, string>;
  closeLabel?: string;
  onClose: () => void;
}

const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  settings,
  closeLabel = 'Close',
  onClose,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [actionNotice, setActionNotice] = useState('');

  useEffect(() => {
    document.body.classList.add('receipt-open');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('receipt-open');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const handlePrint = () => {
    setActionNotice('');
    try {
      window.focus();
      window.print();
    } catch {
      setActionNotice('Print dialog could not open here. Try Download Receipt instead.');
    }
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setActionNotice('');
    try {
      await downloadReceiptPng(sale, settings);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2000);
    } catch {
      setActionNotice('Could not generate the receipt image. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const modalContent = (
    <div
      onClick={onClose}
      className="receipt-portal fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="receipt-card bg-white rounded-xl border border-slate-200 w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
      >
        <div className="shrink-0 px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-white no-print">
          <span className="text-sm font-semibold text-slate-900">Receipt</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
            <span>Exit</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 print-area font-mono text-xs text-slate-900 space-y-4">
          <div className="text-center border-b border-dashed border-slate-300 pb-3">
            <div className="text-base font-bold font-display">
              {settings.business_name || 'No Choice Food Hub'}
            </div>
            <div className="text-slate-600 mt-0.5">
              {settings.branch_address || 'Rizal Avenue, Calbayog City, Western Samar'}
            </div>
            <div className="text-slate-500">{settings.contact_number || '(055) 209-1842'}</div>
          </div>

          <div className="space-y-1 text-slate-700">
            <div className="flex justify-between">
              <span>Receipt #:</span>
              <span className="font-semibold">{sale.receiptNumber}</span>
            </div>
            <div className="flex justify-between">
              <span>Date:</span>
              <span>{formatDateTime(sale.createdAt)}</span>
            </div>
            <div className="flex justify-between">
              <span>Cashier:</span>
              <span>{sale.cashierName}</span>
            </div>
            <div className="flex justify-between">
              <span>Customer:</span>
              <span>{sale.customerName}</span>
            </div>
            <div className="flex justify-between">
              <span>Payment:</span>
              <span className="font-semibold">{sale.paymentMethod}</span>
            </div>
          </div>

          <div className="border-y border-dashed border-slate-300 py-3 space-y-2">
            {sale.items.map((item, idx) => (
              <div key={idx} className="flex justify-between gap-2">
                <div>
                  <div className="font-semibold">{item.productName}</div>
                  <div className="text-slate-500">
                    {item.quantity} x {formatPeso(item.unitPrice)}
                  </div>
                </div>
                <div className="font-semibold tabular-nums">{formatPeso(item.subtotal)}</div>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatPeso(sale.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Discount</span>
              <span className="tabular-nums">{formatPeso(sale.discount)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-200">
              <span>TOTAL</span>
              <span className="tabular-nums">{formatPeso(sale.totalAmount)}</span>
            </div>
            {sale.paymentMethod === 'Cash' ? (
              <>
                <div className="flex justify-between">
                  <span>Cash</span>
                  <span className="tabular-nums">{formatPeso(sale.amountTendered)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>Change</span>
                  <span className="tabular-nums">{formatPeso(sale.changeAmount)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between font-bold">
                <span>Paid ({sale.paymentMethod})</span>
                <span className="tabular-nums">{formatPeso(sale.totalAmount)}</span>
              </div>
            )}
          </div>

          <div className="text-center text-slate-500 pt-2 border-t border-dashed border-slate-300">
            {settings.receipt_footer || 'Thank you for dining with No Choice Food Hub!'}
          </div>
        </div>

        <div className="shrink-0 px-5 py-3.5 bg-slate-50 border-t border-slate-200 space-y-2 no-print">
          {actionNotice && (
            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
              {actionNotice}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              {downloading ? 'Saving...' : downloaded ? 'Downloaded' : 'Download Receipt'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Receipt
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
            >
              {closeLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
