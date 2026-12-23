import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';
import {
  isOwnerOrAdminRole,
  resolveCallerActiveMembership,
} from '../lib/membership.js';
import { warehouseHistoryQuerySchema } from '../lib/warehouse-history-validation.js';
import { iterateCompleteHistory } from '../lib/warehouse-history-export.js';
import {
  streamWarehouseStockHistoryExcel,
  streamWarehouseStockHistoryPdf,
} from '../lib/stock-history-export.js';
import {
  type ActualWeightUnit,
  computeEffectiveWeightKg,
  normalizeActualWeightUnit,
} from '../lib/stock-weights.js';

export const warehouseStockHistoryRouter = Router();

const uuidSchema = z.string().uuid();
const exportFormatSchema = z.enum(['xlsx', 'pdf']);
const PAGE_SIZE = 10;
const EXPORT_BATCH_SIZE = 100;

interface WarehouseHistoryEntry {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg?: number;
  actualWeight?: number | null;
  actualWeightUnit?: ActualWeightUnit | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number;
  quantityKg: number;
}

interface WarehouseHistoryTransaction {
  id: string;
  documentNumber: string;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transactionDate: string;
  referenceNumber: string | null;
  vehicleNumber: string | null;
  supplierName: string | null;
  customerName: string | null;
  createdAt: string;
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
  reversalOfDocumentNumber: string | null;
  entries: WarehouseHistoryEntry[];
}

interface WarehouseHistoryRpcTransaction extends Omit<WarehouseHistoryTransaction, 'actorName'> {}

interface WarehouseHistoryRpcResponse {
  total: number | string;
  transactions: WarehouseHistoryRpcTransaction[];
}

interface WarehouseHistoryFilters {
  commodityId?: string;
  employeeId?: string;
  fromDate?: string;
  toDate?: string;
  supplier?: string;
  customer?: string;
  direction?: 'INWARD' | 'OUTWARD';
}

interface WarehouseHistoryPage {
  transactions: WarehouseHistoryTransaction[];
  pagination: { limit: number; offset: number; total: number };
}

interface WarehouseHistoryActorOption {
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
}

function sendRouteError(res: Response, status: number, message: string, code: string): void {
  res.status(status).json({ success: false, error: { message, code } });
}

async function getWarehouseHistoryContext(
  req: Request,
  res: Response
): Promise<{
  businessId: string;
  businessName: string;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string | null;
  userClient: ReturnType<typeof createUserSupabaseClient>;
} | null> {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    sendRouteError(res, 401, 'Authentication token missing.', 'UNAUTHORIZED');
    return null;
  }

  const warehouseIdResult = uuidSchema.safeParse(req.params.warehouseId);
  if (!warehouseIdResult.success) {
    sendRouteError(res, 400, 'Invalid warehouse ID.', 'VALIDATION_ERROR');
    return null;
  }

  const membership = await resolveCallerActiveMembership(token, userId, res);
  if (!membership) return null;
  if (!isOwnerOrAdminRole(membership.role)) {
    sendRouteError(res, 403, 'Only OWNER and ADMIN members can view warehouse history.', 'FORBIDDEN');
    return null;
  }

  const userClient = createUserSupabaseClient(token);
  const [{ data: warehouse, error }, { data: business }] = await Promise.all([
    userClient
      .from('warehouses')
      .select('id, name, warehouse_code')
      .eq('id', warehouseIdResult.data)
      .eq('business_id', membership.businessId)
      .maybeSingle(),
    userClient
      .from('businesses')
      .select('name')
      .eq('id', membership.businessId)
      .maybeSingle(),
  ]);

  if (error) {
    console.error('[Warehouse History Route] Warehouse access lookup failed:', error);
    sendRouteError(
      res,
      error.code === '42501' ? 403 : 500,
      error.message || 'Failed to verify warehouse access.',
      error.code || 'WAREHOUSE_LOOKUP_FAILED'
    );
    return null;
  }
  if (!warehouse) {
    sendRouteError(res, 404, 'Warehouse not found in the active business.', 'WAREHOUSE_NOT_FOUND');
    return null;
  }

  return {
    businessId: membership.businessId,
    businessName: business?.name || 'DhaanyaOS Business',
    warehouseId: warehouseIdResult.data,
    warehouseName: warehouse.name,
    warehouseCode: (warehouse as { warehouse_code?: string | null }).warehouse_code || null,
    userClient,
  };
}

function parseHistoryFilters(query: Request['query']): {
  filters: WarehouseHistoryFilters;
  offset: number;
} | null {
  const result = warehouseHistoryQuerySchema.safeParse(query);
  if (!result.success) return null;
  const { offset, ...filters } = result.data;
  return { filters, offset };
}

async function resolveActorNames(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  actorIds: string[]
): Promise<Map<string, string>> {
  const actorNames = new Map<string, string>();
  if (actorIds.length === 0) return actorNames;

  const [profileResult, inviteResult] = await Promise.all([
    userClient.from('user_profiles').select('id, full_name').in('id', actorIds),
    userClient
      .from('business_invitations')
      .select('accepted_by, full_name')
      .eq('business_id', businessId)
      .eq('status', 'ACCEPTED')
      .in('accepted_by', actorIds),
  ]);
  const lookupError = profileResult.error || inviteResult.error;
  if (lookupError) {
    const err = new Error(lookupError.message || 'Failed to resolve transaction actor names.') as Error & {
      code?: string;
    };
    err.code = lookupError.code;
    throw err;
  }

  for (const invite of inviteResult.data || []) {
    if (invite.accepted_by && invite.full_name?.trim()) {
      actorNames.set(invite.accepted_by, invite.full_name.trim());
    }
  }
  for (const profile of profileResult.data || []) {
    if (profile.id && profile.full_name?.trim()) {
      actorNames.set(profile.id, profile.full_name.trim());
    }
  }
  return actorNames;
}

async function fetchHistoryPage(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  warehouseId: string,
  filters: WarehouseHistoryFilters,
  limit: number,
  offset: number,
  createdBefore?: string
): Promise<WarehouseHistoryPage> {
  const { data, error } = await userClient.rpc('get_warehouse_stock_history', {
    p_business_id: businessId,
    p_warehouse_id: warehouseId,
    p_commodity_id: filters.commodityId || null,
    p_employee_id: filters.employeeId || null,
    p_from_date: filters.fromDate || null,
    p_to_date: filters.toDate || null,
    p_supplier: filters.supplier || null,
    p_customer: filters.customer || null,
    p_direction: filters.direction || null,
    p_limit: limit,
    p_offset: offset,
    p_created_before: createdBefore || null,
  });

  if (error) {
    const err = new Error(error.message || 'Failed to load warehouse transaction history.') as Error & {
      code?: string;
    };
    err.code = error.code;
    throw err;
  }

  if (!data || typeof data !== 'object' || !Array.isArray((data as WarehouseHistoryRpcResponse).transactions)) {
    throw new Error('Warehouse transaction history returned an invalid response.');
  }

  const rpcResponse = data as WarehouseHistoryRpcResponse;
  const total = Number(rpcResponse.total);
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error('Warehouse transaction history returned an invalid total count.');
  }

  const transactions = rpcResponse.transactions;
  const actorIds = [...new Set(transactions.map((transaction) => transaction.actorUserId))];
  const actorNames = await resolveActorNames(userClient, businessId, actorIds);

  return {
    transactions: transactions.map((transaction) => ({
      ...transaction,
      actorName:
        actorNames.get(transaction.actorUserId) ||
        (transaction.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner'),
      entries: (transaction.entries || []).map((entry) => {
        const weights = computeEffectiveWeightKg({
          enteredQuantity: entry.enteredQuantity,
          enteredUnit: entry.enteredUnit,
          bagWeightKg: entry.bagWeightKg,
          actualWeight: entry.actualWeight ?? null,
          actualWeightUnit: normalizeActualWeightUnit(entry.actualWeightUnit),
          estimatedWeightKg: entry.estimatedWeightKg ?? null,
          actualWeightKg: entry.actualWeightKg ?? null,
          effectiveWeightKg: entry.effectiveWeightKg ?? entry.quantityKg,
        });
        return {
          ...entry,
          estimatedWeightKg: weights.estimatedWeightKg,
          actualWeight: weights.actualWeight,
          actualWeightUnit: weights.actualWeightUnit,
          actualWeightKg: weights.actualWeightKg,
          effectiveWeightKg: weights.effectiveWeightKg,
          quantityKg: weights.effectiveWeightKg,
        };
      }),
    })),
    pagination: { limit, offset, total },
  };
}

async function resolveExportFilterLabels(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  filters: WarehouseHistoryFilters
): Promise<string[]> {
  const labels: string[] = [];

  if (filters.commodityId) {
    const { data, error } = await userClient
      .from('business_commodities')
      .select('name')
      .eq('business_id', businessId)
      .eq('id', filters.commodityId)
      .maybeSingle();
    if (error) {
      throw new Error(error.message || 'Failed to resolve the commodity export filter.');
    }
    labels.push(`Commodity: ${data?.name || 'Selected commodity'}`);
  }

  if (filters.employeeId) {
    const actorNames = await resolveActorNames(userClient, businessId, [filters.employeeId]);
    labels.push(`Employee: ${actorNames.get(filters.employeeId) || 'Selected employee'}`);
  }

  if (filters.fromDate || filters.toDate) {
    labels.push(`Date range: ${filters.fromDate || 'Any'} to ${filters.toDate || 'Any'}`);
  }
  if (filters.direction) labels.push(`Direction: ${filters.direction}`);
  if (filters.supplier) labels.push(`Supplier: ${filters.supplier}`);
  if (filters.customer) labels.push(`Customer: ${filters.customer}`);

  return labels;
}

async function fetchHistoryActors(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  warehouseId: string
): Promise<WarehouseHistoryActorOption[]> {
  const { data, error } = await userClient.rpc('get_warehouse_stock_history_actors', {
    p_business_id: businessId,
    p_warehouse_id: warehouseId,
  });
  if (error) {
    const err = new Error(error.message || 'Failed to load transaction employee options.') as Error & {
      code?: string;
    };
    err.code = error.code;
    throw err;
  }
  if (!Array.isArray(data)) {
    throw new Error('Warehouse transaction actor options returned an invalid response.');
  }

  const actors = data as Array<{ actor_user_id: string; actor_role: 'EMPLOYEE' | 'OWNER_ADMIN' }>;
  const actorNames = await resolveActorNames(
    userClient,
    businessId,
    [...new Set(actors.map((actor) => actor.actor_user_id))]
  );
  return actors.map((actor) => ({
    actorUserId: actor.actor_user_id,
    actorRole: actor.actor_role,
    actorName:
      actorNames.get(actor.actor_user_id) ||
      (actor.actor_role === 'EMPLOYEE' ? 'Employee' : 'Owner'),
  }));
}

async function exportWarehouseHistory(
  res: Response,
  format: 'xlsx' | 'pdf',
  fetchPage: (
    offset: number,
    limit: number,
    createdBefore: string
  ) => Promise<{ transactions: WarehouseHistoryTransaction[]; total: number }>,
  businessName: string,
  warehouseName: string,
  warehouseCode: string | null,
  filterLabels: string[],
  generatedAt: string,
  exportDate: string
): Promise<void> {
  const transactions: WarehouseHistoryTransaction[] = [];
  for await (const transaction of iterateCompleteHistory(fetchPage, EXPORT_BATCH_SIZE)) {
    transactions.push(transaction);
  }

  const exportContext = {
    transactions,
    businessName,
    warehouseName,
    warehouseCode,
    filterLabels,
    generatedAt,
  };

  setExportContentDisposition(res, warehouseName, exportDate, format);
  if (format === 'xlsx') {
    await streamWarehouseStockHistoryExcel(res, exportContext);
  } else {
    res.setHeader('Content-Type', 'application/pdf');
    streamWarehouseStockHistoryPdf(res, exportContext);
  }
}

function makeSafeFilename(value: string): string {
  const filename = value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return filename || 'warehouse';
}

function setExportContentDisposition(
  res: Response,
  warehouseName: string,
  exportDate: string,
  format: 'xlsx' | 'pdf'
): void {
  const filename = `${warehouseName
    .trim()
    .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'warehouse'}-stock-history-${exportDate}.${format}`;
  const asciiFallback = `${makeSafeFilename(warehouseName)}-stock-history-${exportDate}.${format}`;
  const encodedFilename = encodeURIComponent(filename).replace(/[!'()*]/g, (character) => {
    return `%${character.charCodeAt(0).toString(16).toUpperCase()}`;
  });
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedFilename}`
  );
}

warehouseStockHistoryRouter.get(
  '/warehouses/:warehouseId/history/employees',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const context = await getWarehouseHistoryContext(req, res);
    if (!context) return;
    try {
      const employees = await fetchHistoryActors(
        context.userClient,
        context.businessId,
        context.warehouseId
      );
      res.status(200).json({ success: true, data: { employees } });
    } catch (error) {
      console.error('[Warehouse History Route] Actor options lookup failed:', error);
      const code = (error as Error & { code?: string }).code;
      sendRouteError(
        res,
        code === '42501' ? 403 : code === 'P0002' ? 404 : 500,
        error instanceof Error ? error.message : 'Failed to load transaction employee options.',
        code || 'WAREHOUSE_HISTORY_ACTORS_FAILED'
      );
    }
  }
);

warehouseStockHistoryRouter.get(
  '/warehouses/:warehouseId/history',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const context = await getWarehouseHistoryContext(req, res);
    if (!context) return;

    const parsedQuery = parseHistoryFilters(req.query);
    if (!parsedQuery) {
      sendRouteError(res, 400, 'Invalid warehouse history filters.', 'VALIDATION_ERROR');
      return;
    }

    try {
      const page = await fetchHistoryPage(
        context.userClient,
        context.businessId,
        context.warehouseId,
        parsedQuery.filters,
        PAGE_SIZE,
        parsedQuery.offset
      );
      res.status(200).json({ success: true, data: page });
    } catch (error) {
      console.error('[Warehouse History Route] History lookup failed:', error);
      const code = (error as Error & { code?: string }).code;
      sendRouteError(
        res,
        code === '42501' ? 403 : code === 'P0002' ? 404 : code === '22023' ? 400 : 500,
        error instanceof Error ? error.message : 'Failed to load warehouse transaction history.',
        code || 'WAREHOUSE_HISTORY_FAILED'
      );
    }
  }
);

warehouseStockHistoryRouter.get(
  '/warehouses/:warehouseId/history/export',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const context = await getWarehouseHistoryContext(req, res);
    if (!context) return;

    const parsedQuery = parseHistoryFilters(req.query);
    const formatResult = exportFormatSchema.safeParse(req.query.format);
    if (!parsedQuery || !formatResult.success) {
      sendRouteError(res, 400, 'Invalid warehouse history export parameters.', 'VALIDATION_ERROR');
      return;
    }

    try {
      const generatedAt = new Date().toISOString();
      const exportDate = generatedAt.slice(0, 10);
      const fetchPage = async (offset: number, limit: number, createdBefore: string) => {
        const page = await fetchHistoryPage(
          context.userClient,
          context.businessId,
          context.warehouseId,
          parsedQuery.filters,
          limit,
          offset,
          createdBefore
        );
        return { transactions: page.transactions, total: page.pagination.total };
      };
      const filterLabels = await resolveExportFilterLabels(
        context.userClient,
        context.businessId,
        parsedQuery.filters
      );
      await exportWarehouseHistory(
        res,
        formatResult.data,
        fetchPage,
        context.businessName,
        context.warehouseName,
        context.warehouseCode,
        filterLabels,
        generatedAt,
        exportDate
      );
    } catch (error) {
      console.error('[Warehouse History Route] Export failed:', error);
      if (res.headersSent) {
        res.destroy(error instanceof Error ? error : undefined);
        return;
      }
      const code = (error as Error & { code?: string }).code;
      sendRouteError(
        res,
        code === '42501' ? 403 : code === 'P0002' ? 404 : code === '22023' ? 400 : 500,
        error instanceof Error ? error.message : 'Failed to export warehouse transaction history.',
        code || 'WAREHOUSE_HISTORY_EXPORT_FAILED'
      );
    }
  }
);
