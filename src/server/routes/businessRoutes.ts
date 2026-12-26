import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  expenses,
  orderItems,
  orders,
  permissionRequests,
  productCategories,
  products,
  roles,
  saleItems,
  sales,
  systemSettings,
  users,
} from '../../db/schema.ts';
import { authenticateRequest, logActivity, requirePermission, type AuthRequest } from '../auth.ts';

export const businessRouter = Router();

businessRouter.use(authenticateRequest);

// 1. Role-Specific Dashboard Overview
businessRouter.get('/dashboard/overview', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now.getTime() - 7 * 86400000);
    const startOfMonth = new Date(now.getTime() - 30 * 86400000);

    // Base queries needed depending on role
    if (user.roleSlug === 'admin') {
      const [salesTotalRow] = await db
        .select({ total: sql<string>`COALESCE(SUM(${sales.totalAmount}), 0)` })
        .from(sales)
        .where(eq(sales.status, 'Completed'));
      const [todaySalesRow] = await db
        .select({
          total: sql<string>`COALESCE(SUM(${sales.totalAmount}), 0)`,
          txCount: count(sales.id),
        })
        .from(sales)
        .where(and(eq(sales.status, 'Completed'), gte(sales.createdAt, startOfToday)));
      const [expensesTotalRow] = await db
        .select({ total: sql<string>`COALESCE(SUM(${expenses.amount}), 0)` })
        .from(expenses);
      const [empCountRow] = await db.select({ value: count() }).from(users);
      const [pendingUsersRow] = await db
        .select({ value: count() })
        .from(users)
        .where(eq(users.accountStatus, 'Pending'));
      const [prodCountRow] = await db.select({ value: count() }).from(products);
      const [activeOrdersRow] = await db
        .select({ value: count() })
        .from(orders)
        .where(inArray(orders.status, ['Pending', 'Preparing']));
      const [pendingReqRow] = await db
        .select({ value: count() })
        .from(permissionRequests)
        .where(eq(permissionRequests.status, 'Pending'));

      const bestSelling = await db
        .select({
          productName: saleItems.productName,
          unitsSold: sql<number>`COALESCE(SUM(${saleItems.quantity}), 0)::int`,
          revenue: sql<string>`COALESCE(SUM(${saleItems.subtotal}), 0)`,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .where(eq(sales.status, 'Completed'))
        .groupBy(saleItems.productName)
        .orderBy(desc(sql`SUM(${saleItems.quantity})`))
        .limit(5);

      const recentSales = await db
        .select({
          id: sales.id,
          receiptNumber: sales.receiptNumber,
          customerName: sales.customerName,
          paymentMethod: sales.paymentMethod,
          totalAmount: sales.totalAmount,
          createdAt: sales.createdAt,
          cashierName: sql<string>`COALESCE(${users.fullName}, 'Former Staff')`,
        })
        .from(sales)
        .leftJoin(users, eq(sales.cashierId, users.id))
        .where(eq(sales.status, 'Completed'))
        .orderBy(desc(sales.createdAt))
        .limit(6);

      const recentLogs = await db
        .select()
        .from(activityLogs)
        .orderBy(desc(activityLogs.createdAt))
        .limit(8);

      const totalSales = Number(salesTotalRow?.total ?? 0);
      const todaySales = Number(todaySalesRow?.total ?? 0);
      const totalExpenses = Number(expensesTotalRow?.total ?? 0);

      res.json({
        role: 'admin',
        kpis: {
          todaySales,
          todayTransactionsCount: Number(todaySalesRow?.txCount ?? 0),
          totalSales,
          totalExpenses,
          estimatedNetIncome: totalSales - totalExpenses,
          totalEmployees: Number(empCountRow?.value ?? 0),
          pendingAccountsCount: Number(pendingUsersRow?.value ?? 0),
          totalProducts: Number(prodCountRow?.value ?? 0),
          activeOrdersCount: Number(activeOrdersRow?.value ?? 0),
          pendingRequestsCount: Number(pendingReqRow?.value ?? 0),
        },
        bestSelling,
        recentSales,
        recentActivities: recentLogs,
      });
      return;
    }

    if (user.roleSlug === 'manager') {
      const allSales = await db
        .select({
          id: sales.id,
          receiptNumber: sales.receiptNumber,
          customerName: sales.customerName,
          paymentMethod: sales.paymentMethod,
          totalAmount: sales.totalAmount,
          createdAt: sales.createdAt,
          cashierName: sql<string>`COALESCE(${users.fullName}, 'Former Staff')`,
        })
        .from(sales)
        .leftJoin(users, eq(sales.cashierId, users.id))
        .where(eq(sales.status, 'Completed'))
        .orderBy(desc(sales.createdAt));

      const [expensesTotalRow] = await db
        .select({ total: sql<string>`COALESCE(SUM(${expenses.amount}), 0)` })
        .from(expenses);

      const [activeOrdersRow] = await db
        .select({ value: count() })
        .from(orders)
        .where(inArray(orders.status, ['Pending', 'Preparing']));

      const bestSelling = await db
        .select({
          productName: saleItems.productName,
          unitsSold: sql<number>`COALESCE(SUM(${saleItems.quantity}), 0)::int`,
          revenue: sql<string>`COALESCE(SUM(${saleItems.subtotal}), 0)`,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .where(eq(sales.status, 'Completed'))
        .groupBy(saleItems.productName)
        .orderBy(desc(sql`SUM(${saleItems.quantity})`))
        .limit(5);

      const empSummary = await db
        .select({
          id: users.id,
          fullName: users.fullName,
          roleName: roles.name,
          accountStatus: users.accountStatus,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .orderBy(users.id);

      const myRequests = await db
        .select()
        .from(permissionRequests)
        .where(eq(permissionRequests.userId, user.id));

      const totalSales = allSales.reduce((acc, s) => acc + Number(s.totalAmount), 0);
      const todaySalesList = allSales.filter((s) => new Date(s.createdAt) >= startOfToday);
      const dailySales = todaySalesList.reduce((acc, s) => acc + Number(s.totalAmount), 0);
      const weeklySales = allSales
        .filter((s) => new Date(s.createdAt) >= startOfWeek)
        .reduce((acc, s) => acc + Number(s.totalAmount), 0);
      const monthlySales = allSales
        .filter((s) => new Date(s.createdAt) >= startOfMonth)
        .reduce((acc, s) => acc + Number(s.totalAmount), 0);
      const totalExpenses = Number(expensesTotalRow?.total ?? 0);

      res.json({
        role: 'manager',
        kpis: {
          dailySales,
          weeklySales,
          monthlySales,
          totalSales,
          totalExpenses,
          estimatedNetIncome: totalSales - totalExpenses,
          todayTransactionsCount: todaySalesList.length,
          activeOrdersCount: Number(activeOrdersRow?.value ?? 0),
          pendingMyRequests: myRequests.filter((r) => r.status === 'Pending').length,
        },
        bestSelling,
        recentTransactions: allSales.slice(0, 8),
        employeeSummary: empSummary,
      });
      return;
    }

    // Cashier Dashboard (POS-Focused)
    const mySales = await db
      .select()
      .from(sales)
      .where(and(eq(sales.cashierId, user.id), eq(sales.status, 'Completed')))
      .orderBy(desc(sales.createdAt));

    const myOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.cashierId, user.id))
      .orderBy(desc(orders.createdAt));

    const todaySalesList = mySales.filter((s) => new Date(s.createdAt) >= startOfToday);
    const personalTodayTotal = todaySalesList.reduce((acc, s) => acc + Number(s.totalAmount), 0);
    const personalTotal = mySales.reduce((acc, s) => acc + Number(s.totalAmount), 0);
    const activeOrders = myOrders.filter((o) => o.status === 'Pending' || o.status === 'Preparing');
    const completedOrders = myOrders.filter((o) => o.status === 'Completed');

    res.json({
      role: 'cashier',
      kpis: {
        todayTransactionsCount: todaySalesList.length,
        todayPersonalSales: personalTodayTotal,
        totalPersonalSales: personalTotal,
        completedOrdersCount: completedOrders.length,
        activeOrdersCount: activeOrders.length,
      },
      activeOrders: activeOrders.slice(0, 8),
      recentSales: mySales.slice(0, 8),
    });
  } catch (error) {
    console.error('Dashboard overview error:', error);
    res.status(500).json({ error: 'Failed to load dashboard overview.' });
  }
});

// 2. Categories & Products
businessRouter.get('/categories', async (_req, res) => {
  try {
    const rows = await db.select().from(productCategories).orderBy(productCategories.sortOrder);
    res.json({ categories: rows });
  } catch (error) {
    console.error('Categories fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch categories.' });
  }
});

businessRouter.post('/categories', requirePermission('manage_products'), async (req: AuthRequest, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const [created] = await db
      .insert(productCategories)
      .values({ name, description, sortOrder: 10 })
      .returning();

    await logActivity({
      userId: req.authUser!.id,
      actorName: req.authUser!.fullName,
      actorRole: req.authUser!.roleName,
      action: 'CREATE_CATEGORY',
      module: 'Menu Management',
      details: `Created product category "${name}".`,
      targetType: 'category',
      targetId: created.id,
    });
    res.status(201).json({ category: created });
  } catch (error) {
    console.error('Create category error:', error);
    res.status(500).json({ error: 'Failed to create category.' });
  }
});

businessRouter.get('/products', async (_req, res) => {
  try {
    const productRows = await db
      .select({
        id: products.id,
        categoryId: products.categoryId,
        categoryName: productCategories.name,
        sku: products.sku,
        name: products.name,
        description: products.description,
        price: products.price,
        cost: products.cost,
        imageUrl: products.imageUrl,
        isAvailable: products.isAvailable,
        updatedAt: products.updatedAt,
      })
      .from(products)
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .orderBy(products.id);

    const salesCounts = await db
      .select({
        productId: saleItems.productId,
        unitsSold: sql<number>`COALESCE(SUM(${saleItems.quantity}), 0)::int`,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .where(eq(sales.status, 'Completed'))
      .groupBy(saleItems.productId);

    const soldMap = new Map(salesCounts.map((s) => [s.productId, s.unitsSold]));

    const enriched = productRows.map((p) => ({
      ...p,
      unitsSold: soldMap.get(p.id) ?? 0,
    }));

    res.json({ products: enriched });
  } catch (error) {
    console.error('Products fetch error:', error);
    res.status(500).json({ error: 'Failed to load products.' });
  }
});

businessRouter.post('/upload/product-image', requirePermission('manage_products'), async (req: AuthRequest, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl ?? '');
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are allowed.' });
      return;
    }

    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'Image size must be 2MB or less.' });
      return;
    }

    const uploadDir = path.resolve(process.cwd(), 'public', 'uploads');
    fs.mkdirSync(uploadDir, { recursive: true });
    const filename = `product_${crypto.randomUUID()}.${ext}`;
    const targetPath = path.resolve(uploadDir, filename);

    if (!targetPath.startsWith(uploadDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);
    res.json({ imageUrl: `/uploads/${filename}` });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Failed to save uploaded image.' });
  }
});

businessRouter.post('/products', requirePermission('manage_products'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const name = String(req.body?.name ?? '').trim();
    const sku = String(req.body?.sku ?? '').trim().toUpperCase();
    let categoryId = Number(req.body?.categoryId);
    const newCategoryName = String(req.body?.newCategoryName ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const price = Number(req.body?.price);
    const cost = Number(req.body?.cost ?? 0);
    const imageUrl = String(req.body?.imageUrl ?? '').trim();
    const isAvailable = req.body?.isAvailable !== false;

    if (!name || !sku || !Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: 'Valid name, SKU, and positive price are required.' });
      return;
    }

    if (newCategoryName) {
      const existingCat = await db
        .select()
        .from(productCategories)
        .where(eq(productCategories.name, newCategoryName))
        .limit(1);
      if (existingCat[0]) {
        categoryId = existingCat[0].id;
      } else {
        const [createdCat] = await db
          .insert(productCategories)
          .values({ name: newCategoryName, description: '', sortOrder: 10 })
          .returning();
        categoryId = createdCat.id;
      }
    }

    if (!Number.isFinite(categoryId) || categoryId <= 0) {
      res.status(400).json({ error: 'Please select or enter a product category.' });
      return;
    }

    const [created] = await db
      .insert(products)
      .values({
        name,
        sku,
        categoryId,
        description,
        price: price.toFixed(2),
        cost: Math.max(0, cost).toFixed(2),
        imageUrl,
        isAvailable,
      })
      .returning();

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'CREATE_PRODUCT',
      module: 'Menu Management',
      details: `Added menu product "${name}" (${sku}) at ₱${price.toFixed(2)}.`,
      targetType: 'product',
      targetId: created.id,
    });

    res.status(201).json({ product: created });
  } catch (error) {
    console.error('Create product error:', error);
    res.status(500).json({ error: 'Failed to create product. SKU may already exist.' });
  }
});

businessRouter.put('/products/:id', requirePermission('manage_products'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const productId = Number(req.params.id);
    const existingRows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const nextPrice = req.body?.price !== undefined ? Number(req.body.price) : Number(existing.price);
    const nextCost = req.body?.cost !== undefined ? Number(req.body.cost) : Number(existing.cost);
    const priceChanged =
      Math.abs(nextPrice - Number(existing.price)) > 0.001 ||
      Math.abs(nextCost - Number(existing.cost)) > 0.001;

    if (priceChanged && actor.roleSlug !== 'admin' && actor.effectivePermissions['modify_prices'] !== 'yes') {
      res.status(403).json({
        error: 'Modifying product prices requires explicit Administrator approval ("modify_prices").',
        code: 'PERMISSION_REQUIRED',
        permissionCode: 'modify_prices',
        accessLevel: actor.effectivePermissions['modify_prices'] ?? 'restricted',
      });
      return;
    }

    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      res.status(400).json({ error: 'Product price must be greater than zero.' });
      return;
    }

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const description =
      req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
    const categoryId =
      req.body?.categoryId !== undefined ? Number(req.body.categoryId) : existing.categoryId;
    const imageUrl =
      req.body?.imageUrl !== undefined ? String(req.body.imageUrl).trim() : existing.imageUrl;
    const isAvailable =
      req.body?.isAvailable !== undefined ? Boolean(req.body.isAvailable) : existing.isAvailable;

    await db
      .update(products)
      .set({
        name,
        description,
        categoryId,
        price: nextPrice.toFixed(2),
        cost: Math.max(0, nextCost).toFixed(2),
        imageUrl,
        isAvailable,
        updatedAt: new Date(),
      })
      .where(eq(products.id, productId));

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: priceChanged ? 'UPDATE_PRODUCT_PRICE' : 'UPDATE_PRODUCT',
      module: 'Menu Management',
      details: `Updated "${name}"${priceChanged ? ` (price ₱${existing.price} -> ₱${nextPrice.toFixed(2)})` : ''}.`,
      targetType: 'product',
      targetId: productId,
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Update product error:', error);
    res.status(500).json({ error: 'Failed to update product.' });
  }
});

businessRouter.delete('/products/:id', requirePermission('manage_products'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const productId = Number(req.params.id);
    const existing = await db.select().from(products).where(eq(products.id, productId)).limit(1);
    if (!existing[0]) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    await db.delete(products).where(eq(products.id, productId));
    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'DELETE_PRODUCT',
      module: 'Menu Management',
      details: `Deleted menu product "${existing[0].name}" (${existing[0].sku}).`,
      targetType: 'product',
      targetId: productId,
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Delete product error:', error);
    res.status(500).json({ error: 'Failed to delete product.' });
  }
});

// 3. Customer Orders
businessRouter.get(
  '/orders',
  requirePermission('view_sales', { allowPersonalOnly: true }),
  async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const personalOnly =
        user.roleSlug !== 'admin' && user.effectivePermissions['view_sales'] === 'personal_only';

      const orderRows = await db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          cashierId: orders.cashierId,
          cashierName: sql<string>`COALESCE(${users.fullName}, 'Former Staff')`,
          customerName: orders.customerName,
          orderType: orders.orderType,
          tableNumber: orders.tableNumber,
          status: orders.status,
          subtotal: orders.subtotal,
          discount: orders.discount,
          totalAmount: orders.totalAmount,
          notes: orders.notes,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .leftJoin(users, eq(orders.cashierId, users.id))
        .where(personalOnly ? eq(orders.cashierId, user.id) : undefined)
        .orderBy(desc(orders.createdAt))
        .limit(100);

      const orderIds = orderRows.map((o) => o.id);
      const items =
        orderIds.length > 0
          ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
          : [];

      const enriched = orderRows.map((o) => ({
        ...o,
        items: items.filter((i) => i.orderId === o.id),
      }));

      res.json({ orders: enriched });
    } catch (error) {
      console.error('Orders list error:', error);
      res.status(500).json({ error: 'Failed to load orders.' });
    }
  },
);

businessRouter.post('/orders', requirePermission('process_sales'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const customerName = String(req.body?.customerName ?? 'Walk-in Customer').trim() || 'Walk-in Customer';
    const orderType = String(req.body?.orderType ?? 'Dine-In').trim();
    const tableNumber = String(req.body?.tableNumber ?? '').trim();
    const notes = String(req.body?.notes ?? '').trim();
    const discount = Math.max(0, Number(req.body?.discount ?? 0));
    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];

    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Order must contain at least one product.' });
      return;
    }

    const productIds = itemsInput
      .map((i: { productId?: number }) => Number(i?.productId))
      .filter((id: number) => Number.isFinite(id));
    const dbProducts = await db.select().from(products).where(inArray(products.id, productIds));
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    let subtotal = 0;
    const verifiedItems: Array<{
      productId: number;
      productName: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
    }> = [];

    for (const raw of itemsInput) {
      const pid = Number(raw?.productId);
      const qty = Math.floor(Number(raw?.quantity));
      const prod = prodMap.get(pid);
      if (!prod || !prod.isAvailable || qty <= 0) {
        res.status(400).json({ error: 'One or more ordered items are invalid or unavailable.' });
        return;
      }
      const unitPrice = Number(prod.price);
      const lineSub = unitPrice * qty;
      subtotal += lineSub;
      verifiedItems.push({
        productId: prod.id,
        productName: prod.name,
        quantity: qty,
        unitPrice,
        subtotal: lineSub,
      });
    }

    const totalAmount = Math.max(0, subtotal - discount);
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const [createdOrder] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(orders)
        .values({
          orderNumber,
          cashierId: actor.id,
          customerName,
          orderType,
          tableNumber,
          status: 'Pending',
          subtotal: subtotal.toFixed(2),
          discount: discount.toFixed(2),
          totalAmount: totalAmount.toFixed(2),
          notes,
        })
        .returning();

      for (const item of verifiedItems) {
        await tx.insert(orderItems).values({
          orderId: inserted[0].id,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toFixed(2),
          subtotal: item.subtotal.toFixed(2),
        });
      }
      return inserted;
    });

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'CREATE_ORDER',
      module: 'Order Management',
      details: `Created order ${orderNumber} (${orderType}) for ${customerName}, total ₱${totalAmount.toFixed(2)}.`,
      targetType: 'order',
      targetId: createdOrder.id,
    });

    res.status(201).json({ order: { ...createdOrder, items: verifiedItems } });
  } catch (error) {
    console.error('Create order error:', error);
    res.status(500).json({ error: 'Failed to create order.' });
  }
});

businessRouter.patch(
  '/orders/:id/status',
  requirePermission('process_sales'),
  async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const orderId = Number(req.params.id);
      const status = String(req.body?.status ?? '').trim();
      if (!['Pending', 'Preparing', 'Completed', 'Cancelled'].includes(status)) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }

      const existing = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!existing[0]) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      await db
        .update(orders)
        .set({ status, updatedAt: new Date() })
        .where(eq(orders.id, orderId));

      await logActivity({
        userId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.roleName,
        action: 'UPDATE_ORDER_STATUS',
        module: 'Order Management',
        details: `Updated order ${existing[0].orderNumber} status to ${status}.`,
        targetType: 'order',
        targetId: orderId,
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Update order status error:', error);
      res.status(500).json({ error: 'Failed to update order status.' });
    }
  },
);

// 4. Point-of-Sale & Sales Management
businessRouter.get(
  '/sales',
  requirePermission('view_sales', { allowPersonalOnly: true }),
  async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const personalOnly =
        user.roleSlug !== 'admin' && user.effectivePermissions['view_sales'] === 'personal_only';

      const salesRows = await db
        .select({
          id: sales.id,
          receiptNumber: sales.receiptNumber,
          orderId: sales.orderId,
          cashierId: sales.cashierId,
          cashierName: sql<string>`COALESCE(${users.fullName}, 'Former Staff')`,
          customerName: sales.customerName,
          paymentMethod: sales.paymentMethod,
          subtotal: sales.subtotal,
          discount: sales.discount,
          totalAmount: sales.totalAmount,
          amountTendered: sales.amountTendered,
          changeAmount: sales.changeAmount,
          status: sales.status,
          createdAt: sales.createdAt,
        })
        .from(sales)
        .leftJoin(users, eq(sales.cashierId, users.id))
        .where(personalOnly ? eq(sales.cashierId, user.id) : undefined)
        .orderBy(desc(sales.createdAt))
        .limit(150);

      const saleIds = salesRows.map((s) => s.id);
      const items =
        saleIds.length > 0
          ? await db.select().from(saleItems).where(inArray(saleItems.saleId, saleIds))
          : [];

      const enriched = salesRows.map((s) => ({
        ...s,
        items: items.filter((i) => i.saleId === s.id),
      }));

      res.json({ sales: enriched, personalOnly });
    } catch (error) {
      console.error('Fetch sales error:', error);
      res.status(500).json({ error: 'Failed to load sales records.' });
    }
  },
);

businessRouter.post('/sales', requirePermission('process_sales'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const customerName = String(req.body?.customerName ?? 'Walk-in Customer').trim() || 'Walk-in Customer';
    const orderType = String(req.body?.orderType ?? 'Dine-In').trim();
    const tableNumber = String(req.body?.tableNumber ?? '').trim();
    const paymentMethodRaw = String(req.body?.paymentMethod ?? 'Cash').trim();
    const paymentMethod = ['Cash', 'GCash', 'Card'].includes(paymentMethodRaw) ? paymentMethodRaw : 'Cash';
    const notes = String(req.body?.notes ?? '').trim();
    const discount = Math.max(0, Number(req.body?.discount ?? 0));
    const rawTendered = Number(req.body?.amountTendered ?? 0);
    const linkedOrderId = req.body?.orderId ? Number(req.body.orderId) : null;
    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];

    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Cart is empty. Add products before checking out.' });
      return;
    }

    const productIds = itemsInput
      .map((i: { productId?: number }) => Number(i?.productId))
      .filter((id: number) => Number.isFinite(id));
    const dbProducts = await db.select().from(products).where(inArray(products.id, productIds));
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    let subtotal = 0;
    const verifiedItems: Array<{
      productId: number;
      productName: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
    }> = [];

    for (const raw of itemsInput) {
      const pid = Number(raw?.productId);
      const qty = Math.floor(Number(raw?.quantity));
      const prod = prodMap.get(pid);
      if (!prod || !prod.isAvailable || qty <= 0) {
        res.status(400).json({ error: 'One or more cart items are invalid or unavailable.' });
        return;
      }
      const unitPrice = Number(prod.price);
      const lineSub = unitPrice * qty;
      subtotal += lineSub;
      verifiedItems.push({
        productId: prod.id,
        productName: prod.name,
        quantity: qty,
        unitPrice,
        subtotal: lineSub,
      });
    }

    const totalAmount = Math.max(0, subtotal - discount);
    const amountTendered = paymentMethod === 'Cash' ? rawTendered : totalAmount;
    if (paymentMethod === 'Cash' && (!Number.isFinite(amountTendered) || amountTendered < totalAmount)) {
      res.status(400).json({
        error: `Insufficient cash tendered. Total is ₱${totalAmount.toFixed(2)}.`,
      });
      return;
    }

    const changeAmount = Math.max(0, amountTendered - totalAmount);
    const receiptNumber = `RCP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const createdResult = await db.transaction(async (tx) => {
      let orderIdToLink = linkedOrderId;
      if (orderIdToLink) {
        await tx
          .update(orders)
          .set({ status: 'Completed', updatedAt: new Date() })
          .where(eq(orders.id, orderIdToLink));
      } else {
        const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
        const [newOrder] = await tx
          .insert(orders)
          .values({
            orderNumber,
            cashierId: actor.id,
            customerName,
            orderType,
            tableNumber,
            status: 'Completed',
            subtotal: subtotal.toFixed(2),
            discount: discount.toFixed(2),
            totalAmount: totalAmount.toFixed(2),
            notes: notes || 'POS direct checkout',
          })
          .returning();
        orderIdToLink = newOrder.id;
        for (const item of verifiedItems) {
          await tx.insert(orderItems).values({
            orderId: newOrder.id,
            productId: item.productId,
            productName: item.productName,
            quantity: item.quantity,
            unitPrice: item.unitPrice.toFixed(2),
            subtotal: item.subtotal.toFixed(2),
          });
        }
      }

      const [saleRow] = await tx
        .insert(sales)
        .values({
          receiptNumber,
          orderId: orderIdToLink,
          cashierId: actor.id,
          customerName,
          paymentMethod,
          subtotal: subtotal.toFixed(2),
          discount: discount.toFixed(2),
          totalAmount: totalAmount.toFixed(2),
          amountTendered: amountTendered.toFixed(2),
          changeAmount: changeAmount.toFixed(2),
          status: 'Completed',
        })
        .returning();

      for (const item of verifiedItems) {
        await tx.insert(saleItems).values({
          saleId: saleRow.id,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toFixed(2),
          subtotal: item.subtotal.toFixed(2),
        });
      }

      return { sale: { ...saleRow, cashierName: actor.fullName, items: verifiedItems } };
    });

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'COMPLETE_SALE',
      module: 'Point of Sale',
      details: `Completed ${paymentMethod} sale ${receiptNumber} for ${customerName}, total ₱${totalAmount.toFixed(2)}.`,
      targetType: 'sale',
      targetId: createdResult.sale.id,
    });

    res.status(201).json(createdResult);
  } catch (error) {
    console.error('POS checkout error:', error);
    res.status(500).json({ error: 'Failed to complete POS transaction.' });
  }
});

// 6. Expense Management
businessRouter.get('/expenses', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const canView =
      user.roleSlug === 'admin' ||
      user.effectivePermissions['view_financial_reports'] === 'yes' ||
      user.effectivePermissions['manage_expenses'] === 'yes';

    if (!canView) {
      res.status(403).json({
        error: 'Access denied to business expenses.',
        code: 'PERMISSION_REQUIRED',
        permissionCode: 'manage_expenses',
      });
      return;
    }

    const rows = await db
      .select({
        id: expenses.id,
        recordedBy: expenses.recordedBy,
        recordedByName: sql<string>`COALESCE(${users.fullName}, 'Former Staff')`,
        category: expenses.category,
        description: expenses.description,
        amount: expenses.amount,
        expenseDate: expenses.expenseDate,
        referenceNo: expenses.referenceNo,
        createdAt: expenses.createdAt,
      })
      .from(expenses)
      .leftJoin(users, eq(expenses.recordedBy, users.id))
      .orderBy(desc(expenses.expenseDate), desc(expenses.id));

    res.json({ expenses: rows });
  } catch (error) {
    console.error('List expenses error:', error);
    res.status(500).json({ error: 'Failed to load expenses.' });
  }
});

businessRouter.post('/expenses', requirePermission('manage_expenses'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const category = String(req.body?.category ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const amount = Number(req.body?.amount);
    const expenseDate = String(req.body?.expenseDate ?? new Date().toISOString().slice(0, 10)).trim();
    const referenceNo = String(req.body?.referenceNo ?? '').trim();

    if (!category || !description || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Category, description, and positive amount are required.' });
      return;
    }

    const [created] = await db
      .insert(expenses)
      .values({
        recordedBy: actor.id,
        category,
        description,
        amount: amount.toFixed(2),
        expenseDate,
        referenceNo: referenceNo || `EXP-${Date.now().toString().slice(-6)}`,
      })
      .returning();

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'CREATE_EXPENSE',
      module: 'Expense Management',
      details: `Recorded ${category} expense of ₱${amount.toFixed(2)}: ${description}.`,
      targetType: 'expense',
      targetId: created.id,
    });

    res.status(201).json({ expense: created });
  } catch (error) {
    console.error('Create expense error:', error);
    res.status(500).json({ error: 'Failed to record expense.' });
  }
});

businessRouter.delete('/expenses/:id', requirePermission('manage_expenses'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const expenseId = Number(req.params.id);
    const existing = await db.select().from(expenses).where(eq(expenses.id, expenseId)).limit(1);
    if (!existing[0]) {
      res.status(404).json({ error: 'Expense record not found.' });
      return;
    }
    await db.delete(expenses).where(eq(expenses.id, expenseId));
    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'DELETE_EXPENSE',
      module: 'Expense Management',
      details: `Deleted expense record #${expenseId} (${existing[0].description}, ₱${existing[0].amount}).`,
      targetType: 'expense',
      targetId: expenseId,
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Delete expense error:', error);
    res.status(500).json({ error: 'Failed to delete expense.' });
  }
});

// 7. Financial & Business Analytics Reports
businessRouter.get(
  '/reports/financial',
  requirePermission('view_financial_reports'),
  async (_req, res) => {
    try {
      const now = new Date();
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);

      const allSales = await db
        .select({
          id: sales.id,
          receiptNumber: sales.receiptNumber,
          totalAmount: sales.totalAmount,
          createdAt: sales.createdAt,
          cashierName: sql<string>`COALESCE(${users.fullName}, 'Former Staff')`,
        })
        .from(sales)
        .leftJoin(users, eq(sales.cashierId, users.id))
        .where(and(eq(sales.status, 'Completed'), gte(sales.createdAt, thirtyDaysAgo)))
        .orderBy(sales.createdAt);

      const allExpenses = await db.select().from(expenses);

      const dailySalesMap = new Map<string, number>();
      for (let d = 6; d >= 0; d--) {
        const dt = new Date(now.getTime() - d * 86400000).toISOString().slice(0, 10);
        dailySalesMap.set(dt, 0);
      }

      for (const s of allSales) {
        const dayKey = new Date(s.createdAt).toISOString().slice(0, 10);
        if (dailySalesMap.has(dayKey)) {
          dailySalesMap.set(dayKey, (dailySalesMap.get(dayKey) ?? 0) + Number(s.totalAmount));
        }
      }

      const dailySeries = Array.from(dailySalesMap.entries()).map(([date, total]) => ({
        date,
        total,
      }));

      const todayStr = now.toISOString().slice(0, 10);
      const sevenDaysAgo = new Date(now.getTime() - 7 * 86400000);

      const dailyTotal = allSales
        .filter((s) => new Date(s.createdAt).toISOString().slice(0, 10) === todayStr)
        .reduce((acc, s) => acc + Number(s.totalAmount), 0);
      const weeklyTotal = allSales
        .filter((s) => new Date(s.createdAt) >= sevenDaysAgo)
        .reduce((acc, s) => acc + Number(s.totalAmount), 0);
      const monthlyTotal = allSales.reduce((acc, s) => acc + Number(s.totalAmount), 0);
      const totalExpenses = allExpenses.reduce((acc, e) => acc + Number(e.amount), 0);

      const expenseByCategoryMap = new Map<string, number>();
      for (const e of allExpenses) {
        expenseByCategoryMap.set(
          e.category,
          (expenseByCategoryMap.get(e.category) ?? 0) + Number(e.amount),
        );
      }
      const expenseByCategory = Array.from(expenseByCategoryMap.entries()).map(([category, total]) => ({
        category,
        total,
      }));

      const bestSellingProducts = await db
        .select({
          productId: saleItems.productId,
          productName: saleItems.productName,
          unitsSold: sql<number>`COALESCE(SUM(${saleItems.quantity}), 0)::int`,
          revenue: sql<string>`COALESCE(SUM(${saleItems.subtotal}), 0)`,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .where(eq(sales.status, 'Completed'))
        .groupBy(saleItems.productId, saleItems.productName)
        .orderBy(desc(sql`SUM(${saleItems.subtotal})`))
        .limit(8);

      const cashierPerformance = await db
        .select({
          cashierName: sql<string>`COALESCE(${users.fullName}, 'Former Staff')`,
          transactionsCount: count(sales.id),
          totalSales: sql<string>`COALESCE(SUM(${sales.totalAmount}), 0)`,
        })
        .from(sales)
        .leftJoin(users, eq(sales.cashierId, users.id))
        .where(eq(sales.status, 'Completed'))
        .groupBy(users.fullName);

      res.json({
        summary: {
          dailySales: dailyTotal,
          weeklySales: weeklyTotal,
          monthlySales: monthlyTotal,
          totalExpenses,
          estimatedNetIncome: monthlyTotal - totalExpenses,
        },
        dailySeries,
        expenseByCategory,
        bestSellingProducts,
        cashierPerformance,
      });
    } catch (error) {
      console.error('Financial report error:', error);
      res.status(500).json({ error: 'Failed to generate financial reports.' });
    }
  },
);

// 7. System Settings
businessRouter.get('/settings', async (_req, res) => {
  try {
    const rows = await db.select().from(systemSettings);
    const settings: Record<string, string> = {};
    for (const r of rows) {
      settings[r.key] = r.value;
    }
    res.json({ settings });
  } catch (error) {
    console.error('Load settings error:', error);
    res.status(500).json({ error: 'Failed to load system settings.' });
  }
});

businessRouter.put('/settings', requirePermission('system_settings'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const allowedKeys = [
      'business_name',
      'system_abbreviation',
      'branch_address',
      'contact_number',
      'receipt_footer',
      'currency_symbol',
    ];

    for (const key of allowedKeys) {
      if (req.body?.[key] !== undefined) {
        const val = String(req.body[key]).trim();
        await db
          .insert(systemSettings)
          .values({ key, value: val, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: { value: val, updatedAt: new Date() },
          });
      }
    }

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'UPDATE_SYSTEM_SETTINGS',
      module: 'System Settings',
      details: `${actor.fullName} updated No Choice Food Hub system settings.`,
      targetType: 'system_settings',
      targetId: 'global',
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ error: 'Failed to update system settings.' });
  }
});
