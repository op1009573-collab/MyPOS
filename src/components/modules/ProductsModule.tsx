import React, { useEffect, useState } from 'react';
import {
  Edit2,
  FolderPlus,
  ImagePlus,
  Plus,
  Search,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { ApiError, apiFetch, formatPeso } from '../../lib/api.ts';
import type {
  AuthUser,
  ProductCategory,
  ProductRecord,
} from '../../types/index.ts';
import { RestrictedGate } from '../ui/RestrictedGate.tsx';

interface ProductsModuleProps {
  user: AuthUser;
  onPermissionRequested?: () => void;
}

export const ProductsModule: React.FC<ProductsModuleProps> = ({ user, onPermissionRequested }) => {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  const [restrictedError, setRestrictedError] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formSku, setFormSku] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [newInlineCatName, setNewInlineCatName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formCost, setFormCost] = useState('');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formAvailable, setFormAvailable] = useState(true);
  const [saving, setSaving] = useState(false);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<ProductRecord | null>(null);

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  const canManageProducts =
    user.roleSlug === 'admin' || user.effectivePermissions['manage_products'] === 'yes';
  const canModifyPrices =
    user.roleSlug === 'admin' || user.effectivePermissions['modify_prices'] === 'yes';

  const loadData = async () => {
    setLoading(true);
    try {
      const [prodRes, catRes] = await Promise.all([
        apiFetch<{ products: ProductRecord[] }>('/api/products'),
        apiFetch<{ categories: ProductCategory[] }>('/api/categories'),
      ]);
      setProducts(prodRes.products);
      setCategories(catRes.categories);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load products.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  if (!canManageProducts) {
    return (
      <RestrictedGate
        permissionCode="manage_products"
        featureTitle="Menu & Products"
        description="You need administrator approval to add or edit menu items."
        onRequestSubmitted={onPermissionRequested}
      />
    );
  }

  if (restrictedError) {
    return (
      <RestrictedGate
        permissionCode={restrictedError.code}
        featureTitle="Menu & Pricing Restricted"
        description={restrictedError.message}
        onRequestSubmitted={onPermissionRequested}
      />
    );
  }

  const openCreateModal = () => {
    setEditing(null);
    setFormName('');
    setFormSku(`NCFH-${String(products.length + 1).padStart(3, '0')}`);
    setFormCategoryId(categories[0] ? String(categories[0].id) : '__new__');
    setNewInlineCatName('');
    setFormDescription('');
    setFormPrice('');
    setFormCost('0');
    setFormImageUrl('');
    setFormAvailable(true);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (p: ProductRecord) => {
    setEditing(p);
    setFormName(p.name);
    setFormSku(p.sku);
    setFormCategoryId(String(p.categoryId));
    setNewInlineCatName('');
    setFormDescription(p.description);
    setFormPrice(p.price);
    setFormCost(p.cost);
    setFormImageUrl(p.imageUrl);
    setFormAvailable(p.isAvailable);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ imageUrl: string }>('/api/upload/product-image', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: reader.result }),
        });
        setFormImageUrl(res.imageUrl);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Image upload failed.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      let resolvedCategoryId = formCategoryId === '__new__' ? 0 : Number(formCategoryId);
      const inlineCat = newInlineCatName.trim();

      if (editing && formCategoryId === '__new__') {
        if (!inlineCat) {
          setErrorMsg('Please enter a category name.');
          setSaving(false);
          return;
        }
        const catRes = await apiFetch<{ category: ProductCategory }>('/api/categories', {
          method: 'POST',
          body: JSON.stringify({ name: inlineCat, description: '' }),
        });
        resolvedCategoryId = catRes.category.id;
      }

      const payload = {
        name: formName,
        sku: formSku,
        categoryId: resolvedCategoryId,
        newCategoryName: !editing && formCategoryId === '__new__' ? inlineCat : undefined,
        description: formDescription,
        price: Number(formPrice),
        cost: Number(formCost || 0),
        imageUrl: formImageUrl,
        isAvailable: formAvailable,
      };

      if (editing) {
        await apiFetch(`/api/products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setModalOpen(false);
        setRestrictedError({
          code: err.permissionCode ?? 'modify_prices',
          message: err.message,
        });
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to save product.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/products/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setDeleteTarget(null);
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setRestrictedError({
          code: err.permissionCode ?? 'manage_products',
          message: err.message,
        });
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to delete product.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName, description: newCatDesc }),
      });
      setCatModalOpen(false);
      setNewCatName('');
      setNewCatDesc('');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create category.');
    }
  };

  const filtered = products.filter((p) => {
    const matchesCat = catFilter === 'all' || String(p.categoryId) === catFilter;
    const q = search.trim().toLowerCase();
    const matchesQ = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 font-display">Menu &amp; Products</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Add dishes, set prices, and control what appears on the POS counter.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCatModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <FolderPlus className="w-4 h-4" />
            New Category
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      {!canModifyPrices && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-900">
          Price edits require System Administrator approval.
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          <button
            onClick={() => setCatFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              catFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            All Categories
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setCatFilter(String(c.id))}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                catFilter === String(c.id) ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div className="relative min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by product or SKU..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3 font-medium">Product</th>
                <th className="px-5 py-3 font-medium">Category</th>
                <th className="px-5 py-3 font-medium text-right">Est. Cost</th>
                <th className="px-5 py-3 font-medium text-right">POS Price</th>
                <th className="px-5 py-3 font-medium text-right">Units Sold</th>
                <th className="px-5 py-3 font-medium">POS Status</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((p) => {
                const margin = Number(p.price) - Number(p.cost || 0);
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-lg bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Utensils className="w-4 h-4 text-orange-600" />
                          )}
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900">{p.name}</div>
                          <div className="text-xs font-mono text-slate-500">{p.sku}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">{p.categoryName}</td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-600">
                      {formatPeso(p.cost)}
                      <span className="block text-[11px] text-slate-400">
                        Margin {formatPeso(margin)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatPeso(p.price)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-700">
                      {p.unitsSold}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`text-xs font-semibold ${
                          p.isAvailable ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {p.isAvailable ? 'Available' : 'Unavailable'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2">
                      <button
                        onClick={() => openEditModal(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        onClick={() => setDeleteTarget(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center">
                    <div className="max-w-sm mx-auto space-y-2">
                      <div className="text-sm font-semibold text-slate-800">
                        {products.length === 0
                          ? 'No products in your menu yet'
                          : 'No matching products'}
                      </div>
                      <p className="text-xs text-slate-500">
                        {products.length === 0
                          ? 'Add your first menu item and category to start accepting POS orders.'
                          : 'Try clearing the search box or switching to All Categories.'}
                      </p>
                      {products.length === 0 && (
                        <button
                          onClick={openCreateModal}
                          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add First Product
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                {editing ? `Edit ${editing.name}` : 'Add Menu Product'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Product Name</label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editing)}
                    value={formSku}
                    onChange={(e) => setFormSku(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={formCategoryId}
                    onChange={(e) => setFormCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="__new__">+ Create New Category</option>
                  </select>
                  {formCategoryId === '__new__' && (
                    <input
                      type="text"
                      required
                      value={newInlineCatName}
                      onChange={(e) => setNewInlineCatName(e.target.value)}
                      placeholder="Enter category name (e.g. Rice Meals)"
                      className="mt-2 w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Selling Price (₱)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estimated Cost (₱)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formCost}
                    onChange={(e) => setFormCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
                  <ImagePlus className="w-4 h-4" />
                  Upload Dish Image
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleImageFile}
                    className="hidden"
                  />
                </label>
                {formImageUrl && (
                  <span className="text-xs text-emerald-700 truncate max-w-xs">
                    Image attached: {formImageUrl}
                  </span>
                )}
                <label className="inline-flex items-center gap-2 ml-auto text-sm text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formAvailable}
                    onChange={(e) => setFormAvailable(e.target.checked)}
                    className="rounded border-slate-300 text-orange-600"
                  />
                  Available on POS
                </label>
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                >
                  {saving ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Product Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <h2 className="text-base font-bold text-slate-900 font-display">
              Delete Menu Product?
            </h2>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              This will permanently remove{' '}
              <span className="font-semibold text-slate-900">
                {deleteTarget.name} ({deleteTarget.sku})
              </span>{' '}
              from the menu. Past sales receipts and order histories remain intact.
            </p>
            <div className="flex justify-end gap-2 pt-5 mt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDeleteProduct}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {saving ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Category Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <h2 className="text-base font-bold text-slate-900 font-display mb-4">
              Create Menu Category
            </h2>
            <form onSubmit={handleCreateCategory} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Category Name
                </label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                >
                  Create Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
