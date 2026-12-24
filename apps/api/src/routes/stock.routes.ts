import { Router, Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';
import {
  ActiveCallerMembership,
  hasActiveWarehouseAssignment,
  isOwnerOrAdminRole,
  resolveCallerActiveMembership,
} from '../lib/membership.js';
import { directStockTransactionBodySchema } from '../lib/stock-validation.js';
import { ActualWeightUnit, computeEffectiveWeightKg, EnteredStockUnit, normalizeActualWeightUnit } from '../lib/stock-weights.js';

export const stockRouter = Router();

const uuidSchema = z.string().uuid('Invalid warehouse ID.');

stockRouter.post('/transactions', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const context = await getRouteContext(req, res);
    if (!context) return;
    if (!isOwnerOrAdminRole(context.membership.role)) {
      res.status(403).json({
        success: false,
        error: { message: 'Only OWNER and ADMIN members can post stock transactions directly.', code: 'FORBIDDEN' },
      });
      return;
    }

    const parsed = directStockTransactionBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { message: parsed.error.issues[0]?.message || 'Invalid stock transaction.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const payload = parsed.data;
    const items = payload.items.map((item) => ({
      commodity_id: item.commodityId,
      entered_quantity: item.enteredQuantity,
      entered_unit: item.enteredUnit,
      bag_weight_kg: item.enteredUnit === 'BAG' ? item.bagWeightKg : null,
      ...(item.actualWeight != null && item.actualWeightUnit != null
        ? { actual_weight: item.actualWeight, actual_weight_unit: item.actualWeightUnit }
        : {}),
      price_per_unit: item.pricePerUnit ?? null,
      price_unit: item.priceUnit ?? null,
      source_unregistered_submission_id: item.sourceUnregisteredSubmissionId ?? null,
    }));
    const canonicalPayload = {
      business_id: context.membership.businessId,
      warehouse_id: payload.warehouseId,
      transaction_type: payload.transactionType,
      transaction_date: payload.transactionDate,
      reference_number: payload.referenceNumber || null,
      notes: payload.notes || null,
      items,
      vehicle_number: payload.vehicleNumber || null,
      sender_name: payload.senderName || null,
      sender_city: payload.senderCity || null,
      receiver_name: payload.receiverName || null,
      receiver_city: payload.receiverCity || null,
    };
    const requestPayloadHash = createHash('sha256')
      .update(JSON.stringify(canonicalPayload), 'utf8')
      .digest('hex');
    const userClient = createUserSupabaseClient(context.token);
    const { data, error } = await userClient.rpc('post_stock_transaction', {
      p_business_id: context.membership.businessId,
      p_warehouse_id: payload.warehouseId,
      p_transaction_type: payload.transactionType,
      p_transaction_date: payload.transactionDate,
      p_reference_number: payload.referenceNumber || null,
      p_notes: payload.notes || null,
      p_idempotency_key: payload.idempotencyKey,
      p_request_payload_hash: requestPayloadHash,
      p_items: items,
      p_vehicle_number: payload.vehicleNumber || null,
      p_sender_name: payload.senderName || null,
      p_sender_city: payload.senderCity || null,
      p_receiver_name: payload.receiverName || null,
      p_receiver_city: payload.receiverCity || null,
    });

    if (error) {
      const code = error.code || 'STOCK_POST_FAILED';
      const status = code === 'P0002' ? 404
        : code === '42501' ? 403
          : ['P0409', 'P0422', '23505'].includes(code) ? 409
            : code === '22023' ? 400
              : code === 'PGRST202' ? 503 : 500;
      res.status(status).json({
        success: false,
        error: { message: error.message || 'Failed to post stock transaction.', code },
      });
      return;
    }

    res.status(200).json({ success: true, data });
  } catch (err) {
    console.error('[Stock Route] Unexpected error posting stock transaction:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error posting stock transaction.', code: 'INTERNAL_ERROR' },
    });
  }
});

stockRouter.get('/transactions', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const context = await getRouteContext(req, res);
    if (!context) return;
    if (!isOwnerOrAdminRole(context.membership.role)) {
      res.status(403).json({
        success: false,
        error: { message: 'Only OWNER and ADMIN members can view all stock transactions.', code: 'FORBIDDEN' },
      });
      return;
    }

    const limit = Number(req.query.limit ?? 20);
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid stock transaction pagination.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const userClient = createUserSupabaseClient(context.token);
    const { data: transactionRows, error: transactionError, count } = await userClient
      .from('stock_transactions')
      .select('id, warehouse_id, document_number, transaction_type, status, transaction_date, reference_number, notes, vehicle_number, sender_name, sender_city, receiver_name, receiver_city, created_at', { count: 'exact' })
      .eq('business_id', context.membership.businessId)
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (transactionError) {
      res.status(transactionError.code === '42501' ? 403 : 500).json({
        success: false,
        error: { message: transactionError.message || 'Failed to load stock transactions.', code: transactionError.code || 'STOCK_TRANSACTIONS_FAILED' },
      });
      return;
    }

    const transactions = (transactionRows || []) as StockTransactionDbRow[];
    const transactionIds = transactions.map((transaction) => transaction.id);
    const warehouseIds = [...new Set(transactions.map((transaction) => transaction.warehouse_id))];
    const [warehouseResult, entryResult] = transactionIds.length > 0
      ? await Promise.all([
        userClient
          .from('warehouses')
          .select('id, name')
          .eq('business_id', context.membership.businessId)
          .in('id', warehouseIds),
        userClient
          .from('stock_ledger_entries')
          .select('id, transaction_id, commodity_id, entry_type, entered_quantity, entered_unit, bag_weight_kg, estimated_weight_kg, actual_weight, actual_weight_unit, actual_weight_kg, effective_weight_kg, price_per_unit, price_unit, quantity_kg, signed_quantity_kg')
          .eq('business_id', context.membership.businessId)
          .in('transaction_id', transactionIds)
          .order('created_at', { ascending: true }),
      ])
      : [{ data: [], error: null }, { data: [], error: null }];

    if (warehouseResult.error || entryResult.error) {
      const firstError = warehouseResult.error || entryResult.error;
      res.status(firstError?.code === '42501' ? 403 : 500).json({
        success: false,
        error: { message: firstError?.message || 'Failed to load stock transaction details.', code: firstError?.code || 'STOCK_TRANSACTIONS_FAILED' },
      });
      return;
    }

    const entries = (entryResult.data || []) as Array<{
      id: string;
      transaction_id: string;
      commodity_id: string;
      entry_type: string;
      entered_quantity: number | string;
      entered_unit: EnteredStockUnit;
      bag_weight_kg: number | string | null;
      estimated_weight_kg: number | string | null;
      actual_weight: number | string | null;
      actual_weight_unit: string | null;
      actual_weight_kg: number | string | null;
      effective_weight_kg: number | string | null;
      price_per_unit: number | string | null;
      price_unit: string | null;
      quantity_kg: number | string;
      signed_quantity_kg: number | string;
    }>;
    const commodityIds = [...new Set(entries.map((entry) => entry.commodity_id))];
    const { data: commodityRows, error: commodityError } = commodityIds.length > 0
      ? await userClient
        .from('business_commodities')
        .select('id, name')
        .eq('business_id', context.membership.businessId)
        .in('id', commodityIds)
      : { data: [], error: null };

    if (commodityError) {
      res.status(commodityError.code === '42501' ? 403 : 500).json({
        success: false,
        error: { message: commodityError.message || 'Failed to load stock transaction commodities.', code: commodityError.code || 'STOCK_TRANSACTIONS_FAILED' },
      });
      return;
    }

    const warehouseNames = new Map((warehouseResult.data || []).map((warehouse) => [warehouse.id, warehouse.name]));
    const commodityNames = new Map((commodityRows || []).map((commodity) => [commodity.id, commodity.name]));
    const entriesByTransaction = new Map<string, typeof entries>();
    for (const entry of entries) {
      const transactionEntries = entriesByTransaction.get(entry.transaction_id) || [];
      transactionEntries.push(entry);
      entriesByTransaction.set(entry.transaction_id, transactionEntries);
    }

    res.status(200).json({
      success: true,
      data: {
        transactions: transactions.map((transaction) => ({
          id: transaction.id,
          warehouseId: transaction.warehouse_id,
          warehouseName: warehouseNames.get(transaction.warehouse_id) || 'Warehouse',
          documentNumber: transaction.document_number,
          transactionType: transaction.transaction_type,
          status: transaction.status,
          transactionDate: transaction.transaction_date,
          referenceNumber: transaction.reference_number,
          notes: transaction.notes,
          vehicleNumber: transaction.vehicle_number,
          senderName: transaction.sender_name,
          senderCity: transaction.sender_city,
          receiverName: transaction.receiver_name,
          receiverCity: transaction.receiver_city,
          createdAt: transaction.created_at,
          entries: (entriesByTransaction.get(transaction.id) || []).map((entry) => {
            const enteredQuantity = Number(entry.entered_quantity);
            const bagWeightKg = entry.bag_weight_kg === null ? null : Number(entry.bag_weight_kg);
            const weights = computeEffectiveWeightKg({
              enteredQuantity,
              enteredUnit: entry.entered_unit,
              bagWeightKg,
              actualWeight: entry.actual_weight === null ? null : Number(entry.actual_weight),
              actualWeightUnit: normalizeActualWeightUnit(entry.actual_weight_unit),
              estimatedWeightKg: entry.estimated_weight_kg === null ? null : Number(entry.estimated_weight_kg),
              actualWeightKg: entry.actual_weight_kg === null ? null : Number(entry.actual_weight_kg),
              effectiveWeightKg: toKgNumber(entry.effective_weight_kg ?? entry.quantity_kg),
            });
            return {
              id: entry.id,
              commodityId: entry.commodity_id,
              commodityName: commodityNames.get(entry.commodity_id) || 'Commodity',
              entryType: entry.entry_type,
              enteredQuantity,
              enteredUnit: entry.entered_unit,
              bagWeightKg,
              estimatedWeightKg: weights.estimatedWeightKg,
              actualWeight: weights.actualWeight,
              actualWeightUnit: weights.actualWeightUnit,
              actualWeightKg: weights.actualWeightKg,
              effectiveWeightKg: weights.effectiveWeightKg,
              pricePerUnit: entry.price_per_unit === null ? null : Number(entry.price_per_unit),
              priceUnit: entry.price_unit,
              quantityKg: weights.effectiveWeightKg,
              signedQuantityKg: toKgNumber(entry.signed_quantity_kg),
            };
          }),
        })),
        pagination: { limit, offset, total: count || 0 },
      },
    });
  } catch (err) {
    console.error('[Stock Route] Unexpected error loading stock transactions:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error loading stock transactions.', code: 'INTERNAL_ERROR' },
    });
  }
});

interface WarehouseDbRow {
  id: string;
  business_id: string;
  warehouse_code: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  storage_focus: string | null;
  total_capacity_kg: number | string | null;
  status: string;
}

interface WarehouseCommodityDbRow {
  warehouse_id: string;
  commodity_id: string;
}

interface BusinessCommodityDbRow {
  id: string;
  name: string;
  is_active: boolean;
}

interface BalanceDbRow {
  warehouse_id: string;
  commodity_id: string;
  available_quantity_kg: number | string;
  updated_at: string;
}

interface StockTransactionDbRow {
  id: string;
  warehouse_id: string;
  document_number: string;
  transaction_type: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transaction_date: string;
  reference_number: string | null;
  notes: string | null;
  vehicle_number: string | null;
  sender_name: string | null;
  sender_city: string | null;
  receiver_name: string | null;
  receiver_city: string | null;
  created_at: string;
}

interface StockLedgerEntryDbRow {
  id: string;
  transaction_id: string;
  warehouse_id: string;
  commodity_id: string;
  entry_type: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: number;
  entered_quantity: number | string;
  entered_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bag_weight_kg: number | string | null;
  estimated_weight_kg?: number | string | null;
  actual_weight?: number | string | null;
  actual_weight_unit?: string | null;
  actual_weight_kg?: number | string | null;
  effective_weight_kg?: number | string | null;
  price_per_unit: number | string | null;
  price_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null;
  quantity_kg: number | string;
  signed_quantity_kg: number | string;
  created_at: string;
}

function roundKg(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function toKgNumber(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? roundKg(parsed) : 0;
}

function toNullablePositiveKg(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? roundKg(parsed) : null;
}

function computeCapacityStats(totalStockKg: number, totalCapacityKg: number | null) {
  if (totalCapacityKg === null || totalCapacityKg <= 0) {
    return {
      totalCapacityKg: null,
      emptyCapacityKg: null,
      occupiedPercentage: null,
    };
  }
  const emptyCapacityKg = roundKg(Math.max(0, totalCapacityKg - totalStockKg));
  const occupiedPercentage = Math.round((totalStockKg / totalCapacityKg) * 1000) / 10;
  return {
    totalCapacityKg,
    emptyCapacityKg,
    occupiedPercentage,
  };
}

async function getRouteContext(
  req: Request,
  res: Response
): Promise<{ token: string; userId: string; membership: ActiveCallerMembership } | null> {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return null;
  }

  const membership = await resolveCallerActiveMembership(token, userId, res);
  if (!membership) return null;

  return { token, userId, membership };
}

/**
 * GET /api/stock/overview
 * Returns stock overview aggregated across accessible warehouses
 * (commodity-wise and warehouse-wise stock representations). Owners/admins may
 * opt in to including inactive warehouses for management views.
 */
stockRouter.get('/overview', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const context = await getRouteContext(req, res);
    if (!context) return;

    const { token, userId, membership } = context;
    const userClient = createUserSupabaseClient(token);
    const isOwnerOrAdmin = isOwnerOrAdminRole(membership.role);
    const includeInactive = req.query.includeInactive === 'true' && isOwnerOrAdmin;

    let assignedIds: string[] | null = null;
    if (!isOwnerOrAdmin) {
      const { data: assignRows, error: assignErr } = await userClient.rpc(
        'get_business_warehouse_assignments'
      );
      if (assignErr) {
        res.status(assignErr.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: assignErr.message || 'Failed to verify assigned warehouses.',
            code: assignErr.code || 'FETCH_ASSIGNMENTS_FAILED',
          },
        });
        return;
      }

      assignedIds = ((assignRows || []) as Array<{ warehouse_id: string; user_id: string }>)
        .filter((row) => row.user_id === userId)
        .map((row) => row.warehouse_id)
        .filter((id): id is string => Boolean(id));

      if (assignedIds.length === 0) {
        res.status(200).json({
          success: true,
          data: {
            totals: {
              totalStockKg: 0,
              warehouseCount: 0,
              commodityCount: 0,
              commoditiesWithStockCount: 0,
              totalInwardKg: 0,
              totalOutwardKg: 0,
              totalCapacityKg: null,
              totalEmptyCapacityKg: null,
              warehousesWithCapacityCount: 0,
            },
            commoditySummary: [],
            warehouseSummary: [],
          },
        });
        return;
      }
    }

    let whQuery = userClient
      .from('warehouses')
      .select('id, business_id, warehouse_code, name, address, city, state, storage_focus, total_capacity_kg, status')
      .eq('business_id', membership.businessId)
      .order('created_at', { ascending: false });

    if (!includeInactive) {
      whQuery = whQuery.eq('status', 'ACTIVE');
    }

    if (assignedIds !== null) {
      whQuery = whQuery.in('id', assignedIds);
    }

    const { data: warehouseRowsRaw, error: whErr } = await whQuery;
    if (whErr) {
      res.status(whErr.code === '42501' ? 403 : 500).json({
        success: false,
        error: {
          message: whErr.message || 'Failed to load warehouses.',
          code: whErr.code || 'FETCH_WAREHOUSES_FAILED',
        },
      });
      return;
    }

    const warehouses = (warehouseRowsRaw || []) as WarehouseDbRow[];
    const warehouseIds = warehouses.map((w) => w.id);

    if (warehouseIds.length === 0) {
      res.status(200).json({
        success: true,
        data: {
          totals: {
            totalStockKg: 0,
            warehouseCount: 0,
            commodityCount: 0,
            commoditiesWithStockCount: 0,
            totalInwardKg: 0,
            totalOutwardKg: 0,
            totalCapacityKg: null,
            totalEmptyCapacityKg: null,
            warehousesWithCapacityCount: 0,
          },
          commoditySummary: [],
          warehouseSummary: [],
        },
      });
      return;
    }

    const [wcRes, bcRes, balRes, txRes, entryRes] = await Promise.all([
      userClient
        .from('warehouse_commodities')
        .select('warehouse_id, commodity_id')
        .eq('business_id', membership.businessId)
        .in('warehouse_id', warehouseIds),
      userClient
        .from('business_commodities')
        .select('id, name, is_active')
        .eq('business_id', membership.businessId)
        .order('name', { ascending: true }),
      userClient
        .from('warehouse_commodity_balances')
        .select('warehouse_id, commodity_id, available_quantity_kg, updated_at')
        .eq('business_id', membership.businessId)
        .in('warehouse_id', warehouseIds),
      userClient
        .from('stock_transactions')
        .select('id, warehouse_id, transaction_type, status')
        .eq('business_id', membership.businessId)
        .in('warehouse_id', warehouseIds)
        .eq('status', 'POSTED'),
      userClient
        .from('stock_ledger_entries')
        .select('transaction_id, warehouse_id, entry_type, quantity_kg')
        .eq('business_id', membership.businessId)
        .in('warehouse_id', warehouseIds),
    ]);

    if (wcRes.error || bcRes.error || balRes.error || txRes.error || entryRes.error) {
      const firstErr = wcRes.error || bcRes.error || balRes.error || txRes.error || entryRes.error;
      res.status(firstErr?.code === '42501' ? 403 : 500).json({
        success: false,
        error: {
          message: firstErr?.message || 'Failed to load stock overview.',
          code: firstErr?.code || 'STOCK_OVERVIEW_FAILED',
        },
      });
      return;
    }

    const commodityMetaMap = new Map<string, BusinessCommodityDbRow>();
    for (const c of (bcRes.data || []) as BusinessCommodityDbRow[]) {
      commodityMetaMap.set(c.id, c);
    }

    const balanceMap = new Map<string, BalanceDbRow>();
    for (const b of (balRes.data || []) as BalanceDbRow[]) {
      balanceMap.set(`${b.warehouse_id}:${b.commodity_id}`, b);
    }

    // Track inward/outward totals for non-reversed POSTED transactions
    const postedTxIds = new Set(
      ((txRes.data || []) as Array<{ id: string; status: string }>)
        .filter((tx) => tx.status === 'POSTED')
        .map((tx) => tx.id)
    );
    const inwardByWarehouse = new Map<string, number>();
    const outwardByWarehouse = new Map<string, number>();
    let totalInwardKg = 0;
    let totalOutwardKg = 0;

    for (const entry of (entryRes.data || []) as Array<{
      transaction_id: string;
      warehouse_id: string;
      entry_type: string;
      quantity_kg: number | string;
    }>) {
      if (!postedTxIds.has(entry.transaction_id)) continue;
      const qty = toKgNumber(entry.quantity_kg);
      if (entry.entry_type === 'OPENING' || entry.entry_type === 'INWARD') {
        totalInwardKg = roundKg(totalInwardKg + qty);
        inwardByWarehouse.set(
          entry.warehouse_id,
          roundKg((inwardByWarehouse.get(entry.warehouse_id) || 0) + qty)
        );
      } else if (entry.entry_type === 'OUTWARD') {
        totalOutwardKg = roundKg(totalOutwardKg + qty);
        outwardByWarehouse.set(
          entry.warehouse_id,
          roundKg((outwardByWarehouse.get(entry.warehouse_id) || 0) + qty)
        );
      }
    }

    // Group assigned + balanced commodity IDs per warehouse
    const commodityIdsByWarehouse = new Map<string, Set<string>>();
    for (const w of warehouses) {
      commodityIdsByWarehouse.set(w.id, new Set<string>());
    }
    for (const wc of (wcRes.data || []) as WarehouseCommodityDbRow[]) {
      commodityIdsByWarehouse.get(wc.warehouse_id)?.add(wc.commodity_id);
    }
    for (const b of (balRes.data || []) as BalanceDbRow[]) {
      commodityIdsByWarehouse.get(b.warehouse_id)?.add(b.commodity_id);
    }

    const commodityAgg = new Map<
      string,
      {
        commodityId: string;
        name: string;
        isActive: boolean;
        totalQuantityKg: number;
        warehouses: Array<{
          warehouseId: string;
          warehouseName: string;
          warehouseCode: string;
          availableQuantityKg: number;
        }>;
      }
    >();

    let totalStockKg = 0;
    let totalCapacityKgSum = 0;
    let totalEmptyCapacityKgSum = 0;
    let warehousesWithCapacityCount = 0;

    const warehouseSummary = warehouses.map((wh) => {
      const cIds = Array.from(commodityIdsByWarehouse.get(wh.id) || []);
      let whTotalKg = 0;

      const commodities = cIds
        .map((commodityId) => {
          const meta = commodityMetaMap.get(commodityId);
          const bal = balanceMap.get(`${wh.id}:${commodityId}`);
          const availableQuantityKg = bal ? toKgNumber(bal.available_quantity_kg) : 0;
          const name = meta?.name || 'Commodity';
          const isActive = meta?.is_active ?? true;

          whTotalKg = roundKg(whTotalKg + availableQuantityKg);

          const existingAgg = commodityAgg.get(commodityId) || {
            commodityId,
            name,
            isActive,
            totalQuantityKg: 0,
            warehouses: [],
          };
          existingAgg.totalQuantityKg = roundKg(existingAgg.totalQuantityKg + availableQuantityKg);
          existingAgg.warehouses.push({
            warehouseId: wh.id,
            warehouseName: wh.name,
            warehouseCode: wh.warehouse_code,
            availableQuantityKg,
          });
          commodityAgg.set(commodityId, existingAgg);

          return {
            commodityId,
            name,
            isActive,
            availableQuantityKg,
            updatedAt: bal?.updated_at || null,
          };
        })
        .sort((a, b) => b.availableQuantityKg - a.availableQuantityKg || a.name.localeCompare(b.name));

      totalStockKg = roundKg(totalStockKg + whTotalKg);
      const capacityStats = computeCapacityStats(
        whTotalKg,
        toNullablePositiveKg(wh.total_capacity_kg)
      );
      if (capacityStats.totalCapacityKg !== null && capacityStats.emptyCapacityKg !== null) {
        warehousesWithCapacityCount += 1;
        totalCapacityKgSum = roundKg(totalCapacityKgSum + capacityStats.totalCapacityKg);
        totalEmptyCapacityKgSum = roundKg(
          totalEmptyCapacityKgSum + capacityStats.emptyCapacityKg
        );
      } else if (whTotalKg > 0) {
        totalCapacityKgSum = roundKg(totalCapacityKgSum + whTotalKg);
      }

      return {
        id: wh.id,
        warehouseCode: wh.warehouse_code,
        name: wh.name,
        address: wh.address,
        city: wh.city,
        state: wh.state,
        storageFocus: wh.storage_focus,
        status: wh.status,
        totalStockKg: whTotalKg,
        totalCapacityKg: capacityStats.totalCapacityKg,
        emptyCapacityKg: capacityStats.emptyCapacityKg,
        occupiedPercentage: capacityStats.occupiedPercentage,
        inwardTotalKg: inwardByWarehouse.get(wh.id) || 0,
        outwardTotalKg: outwardByWarehouse.get(wh.id) || 0,
        commodityCount: commodities.length,
        commodities,
      };
    });

    const commoditySummary = Array.from(commodityAgg.values())
      .map((item) => ({
        commodityId: item.commodityId,
        name: item.name,
        isActive: item.isActive,
        totalQuantityKg: item.totalQuantityKg,
        warehouseCount: item.warehouses.length,
        warehouses: item.warehouses.sort(
          (a, b) => b.availableQuantityKg - a.availableQuantityKg || a.warehouseName.localeCompare(b.warehouseName)
        ),
      }))
      .sort((a, b) => b.totalQuantityKg - a.totalQuantityKg || a.name.localeCompare(b.name));

    res.status(200).json({
      success: true,
      data: {
        totals: {
          totalStockKg,
          warehouseCount: warehouseSummary.length,
          commodityCount: commoditySummary.length,
          commoditiesWithStockCount: commoditySummary.filter((c) => c.totalQuantityKg > 0).length,
          totalInwardKg,
          totalOutwardKg,
          totalCapacityKg:
            warehousesWithCapacityCount > 0 || totalCapacityKgSum > 0
              ? totalCapacityKgSum
              : null,
          totalEmptyCapacityKg: warehousesWithCapacityCount > 0 ? totalEmptyCapacityKgSum : null,
          warehousesWithCapacityCount,
        },
        commoditySummary,
        warehouseSummary,
      },
    });
  } catch (err) {
    console.error('[Stock Route] Unexpected error building stock overview:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error loading stock overview.', code: 'INTERNAL_ERROR' },
    });
  }
});

/**
 * GET /api/stock/warehouses/:warehouseId
 * Returns detailed commodity stock balances and recent posted movements for a single warehouse.
 */
stockRouter.get(
  '/warehouses/:warehouseId',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const context = await getRouteContext(req, res);
      if (!context) return;

      const idResult = uuidSchema.safeParse(req.params.warehouseId);
      if (!idResult.success) {
        res.status(400).json({
          success: false,
          error: { message: 'Invalid warehouse ID.', code: 'VALIDATION_ERROR' },
        });
        return;
      }

      const warehouseId = idResult.data;
      const { token, userId, membership } = context;
      const userClient = createUserSupabaseClient(token);
      const isOwnerOrAdmin = isOwnerOrAdminRole(membership.role);

      const { data: warehouseRow, error: whErr } = await userClient
        .from('warehouses')
        .select('id, business_id, warehouse_code, name, address, city, state, storage_focus, total_capacity_kg, status')
        .eq('id', warehouseId)
        .eq('business_id', membership.businessId)
        .maybeSingle();

      if (whErr) {
        res.status(whErr.code === '42501' ? 403 : 500).json({
          success: false,
          error: { message: whErr.message || 'Failed to load warehouse.', code: 'LOOKUP_FAILED' },
        });
        return;
      }

      if (!warehouseRow) {
        res.status(403).json({
          success: false,
          error: { message: 'Warehouse not found in your business or access denied.', code: 'FORBIDDEN' },
        });
        return;
      }

      if (!isOwnerOrAdmin) {
        if ((warehouseRow.status || '').toUpperCase() !== 'ACTIVE') {
          res.status(403).json({
            success: false,
            error: { message: 'This warehouse is not currently active.', code: 'FORBIDDEN' },
          });
          return;
        }

        const { assigned, error: assignErr } = await hasActiveWarehouseAssignment(
          token,
          userId,
          warehouseId
        );
        if (assignErr) {
          res.status(500).json({
            success: false,
            error: { message: assignErr, code: 'ASSIGNMENT_CHECK_FAILED' },
          });
          return;
        }
        if (!assigned) {
          res.status(403).json({
            success: false,
            error: { message: 'You are not assigned to this warehouse.', code: 'WAREHOUSE_NOT_ASSIGNED' },
          });
          return;
        }
      }

      const [wcRes, bcRes, balRes, txRes, allEntryRes] = await Promise.all([
        userClient
          .from('warehouse_commodities')
          .select('warehouse_id, commodity_id')
          .eq('business_id', membership.businessId)
          .eq('warehouse_id', warehouseId),
        userClient
          .from('business_commodities')
          .select('id, name, is_active')
          .eq('business_id', membership.businessId),
        userClient
          .from('warehouse_commodity_balances')
          .select('warehouse_id, commodity_id, available_quantity_kg, updated_at')
          .eq('business_id', membership.businessId)
          .eq('warehouse_id', warehouseId),
        userClient
          .from('stock_transactions')
          .select('id, warehouse_id, document_number, transaction_type, status, transaction_date, reference_number, notes, vehicle_number, sender_name, sender_city, receiver_name, receiver_city, created_at')
          .eq('business_id', membership.businessId)
          .eq('warehouse_id', warehouseId)
          .order('transaction_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(20),
        userClient
          .from('stock_ledger_entries')
          .select('id, transaction_id, warehouse_id, commodity_id, entry_type, direction, entered_quantity, entered_unit, bag_weight_kg, estimated_weight_kg, actual_weight, actual_weight_unit, actual_weight_kg, effective_weight_kg, price_per_unit, price_unit, quantity_kg, signed_quantity_kg, created_at')
          .eq('business_id', membership.businessId)
          .eq('warehouse_id', warehouseId)
          .order('created_at', { ascending: false }),
      ]);

      if (wcRes.error || bcRes.error || balRes.error || txRes.error || allEntryRes.error) {
        const firstErr =
          wcRes.error || bcRes.error || balRes.error || txRes.error || allEntryRes.error;
        res.status(firstErr?.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: firstErr?.message || 'Failed to load warehouse stock details.',
            code: firstErr?.code || 'WAREHOUSE_STOCK_FAILED',
          },
        });
        return;
      }

      const commodityMetaMap = new Map<string, BusinessCommodityDbRow>();
      for (const c of (bcRes.data || []) as BusinessCommodityDbRow[]) {
        commodityMetaMap.set(c.id, c);
      }

      const balanceMap = new Map<string, BalanceDbRow>();
      for (const b of (balRes.data || []) as BalanceDbRow[]) {
        balanceMap.set(b.commodity_id, b);
      }

      const commodityIds = new Set<string>();
      for (const wc of (wcRes.data || []) as WarehouseCommodityDbRow[]) {
        commodityIds.add(wc.commodity_id);
      }
      for (const b of (balRes.data || []) as BalanceDbRow[]) {
        commodityIds.add(b.commodity_id);
      }

      let totalStockKg = 0;
      const commodities = Array.from(commodityIds)
        .map((commodityId) => {
          const meta = commodityMetaMap.get(commodityId);
          const bal = balanceMap.get(commodityId);
          const availableQuantityKg = bal ? toKgNumber(bal.available_quantity_kg) : 0;
          totalStockKg = roundKg(totalStockKg + availableQuantityKg);
          return {
            commodityId,
            name: meta?.name || 'Commodity',
            isActive: meta?.is_active ?? true,
            availableQuantityKg,
            updatedAt: bal?.updated_at || null,
          };
        })
        .sort((a, b) => b.availableQuantityKg - a.availableQuantityKg || a.name.localeCompare(b.name));

      const transactions = (txRes.data || []) as StockTransactionDbRow[];
      const postedTxStatusMap = new Map<string, string>();
      for (const tx of transactions) {
        postedTxStatusMap.set(tx.id, tx.status);
      }

      // Also fetch status for all warehouse transactions to accurately compute posted totals
      const { data: allTxStatusRows } = await userClient
        .from('stock_transactions')
        .select('id, status')
        .eq('business_id', membership.businessId)
        .eq('warehouse_id', warehouseId)
        .eq('status', 'POSTED');

      const postedTxIdSet = new Set((allTxStatusRows || []).map((t) => t.id));
      let inwardTotalKg = 0;
      let outwardTotalKg = 0;

      const entriesByTx = new Map<
        string,
        Array<{
          id: string;
          commodityId: string;
          commodityName: string;
          entryType: string;
          enteredQuantity: number;
          enteredUnit: string;
          bagWeightKg: number | null;
          estimatedWeightKg: number;
          actualWeight: number | null;
          actualWeightUnit: ActualWeightUnit | null;
          actualWeightKg: number | null;
          effectiveWeightKg: number;
          pricePerUnit: number | null;
          priceUnit: string | null;
          quantityKg: number;
          signedQuantityKg: number;
        }>
      >();

      for (const entry of (allEntryRes.data || []) as StockLedgerEntryDbRow[]) {
        const enteredQuantity = toKgNumber(entry.entered_quantity);
        const bagWeightKg = entry.bag_weight_kg !== null ? toKgNumber(entry.bag_weight_kg) : null;
        const weights = computeEffectiveWeightKg({
          enteredQuantity,
          enteredUnit: entry.entered_unit,
          bagWeightKg,
          actualWeight: entry.actual_weight === undefined || entry.actual_weight === null ? null : Number(entry.actual_weight),
          actualWeightUnit: normalizeActualWeightUnit(entry.actual_weight_unit),
          estimatedWeightKg: entry.estimated_weight_kg === undefined || entry.estimated_weight_kg === null ? null : Number(entry.estimated_weight_kg),
          actualWeightKg: entry.actual_weight_kg === undefined || entry.actual_weight_kg === null ? null : Number(entry.actual_weight_kg),
          effectiveWeightKg: toKgNumber(entry.effective_weight_kg ?? entry.quantity_kg),
        });
        const qtyKg = weights.effectiveWeightKg;
        if (postedTxIdSet.has(entry.transaction_id)) {
          if (entry.entry_type === 'OPENING' || entry.entry_type === 'INWARD') {
            inwardTotalKg = roundKg(inwardTotalKg + qtyKg);
          } else if (entry.entry_type === 'OUTWARD') {
            outwardTotalKg = roundKg(outwardTotalKg + qtyKg);
          }
        }

        const list = entriesByTx.get(entry.transaction_id) || [];
        list.push({
          id: entry.id,
          commodityId: entry.commodity_id,
          commodityName: commodityMetaMap.get(entry.commodity_id)?.name || 'Commodity',
          entryType: entry.entry_type,
          enteredQuantity,
          enteredUnit: entry.entered_unit,
          bagWeightKg,
          estimatedWeightKg: weights.estimatedWeightKg,
          actualWeight: weights.actualWeight,
          actualWeightUnit: weights.actualWeightUnit,
          actualWeightKg: weights.actualWeightKg,
          effectiveWeightKg: weights.effectiveWeightKg,
          pricePerUnit: entry.price_per_unit !== null ? Number(entry.price_per_unit) : null,
          priceUnit: entry.price_unit,
          quantityKg: qtyKg,
          signedQuantityKg: toKgNumber(entry.signed_quantity_kg),
        });
        entriesByTx.set(entry.transaction_id, list);
      }

      const recentTransactions = transactions.map((tx) => ({
        id: tx.id,
        documentNumber: tx.document_number,
        transactionType: tx.transaction_type,
        status: tx.status,
        transactionDate: tx.transaction_date,
        referenceNumber: tx.reference_number,
        notes: tx.notes,
        vehicleNumber: tx.vehicle_number,
        senderName: tx.sender_name,
        senderCity: tx.sender_city,
        receiverName: tx.receiver_name,
        receiverCity: tx.receiver_city,
        createdAt: tx.created_at,
        entries: entriesByTx.get(tx.id) || [],
      }));

      const capacityStats = computeCapacityStats(
        totalStockKg,
        toNullablePositiveKg((warehouseRow as WarehouseDbRow).total_capacity_kg)
      );

      res.status(200).json({
        success: true,
        data: {
          warehouse: {
            id: warehouseRow.id,
            warehouseCode: warehouseRow.warehouse_code,
            name: warehouseRow.name,
            address: warehouseRow.address,
            city: warehouseRow.city,
            state: warehouseRow.state,
            storageFocus: warehouseRow.storage_focus,
            totalCapacityKg: capacityStats.totalCapacityKg,
            status: warehouseRow.status,
          },
          totals: {
            totalStockKg,
            totalCapacityKg: capacityStats.totalCapacityKg,
            emptyCapacityKg: capacityStats.emptyCapacityKg,
            occupiedPercentage: capacityStats.occupiedPercentage,
            commodityCount: commodities.length,
            inwardTotalKg,
            outwardTotalKg,
          },
          commodities,
          recentTransactions,
        },
      });
    } catch (err) {
      console.error('[Stock Route] Unexpected error loading warehouse stock details:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Internal server error loading warehouse stock details.', code: 'INTERNAL_ERROR' },
      });
    }
  }
);
