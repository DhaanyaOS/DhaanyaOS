import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';
import {
  isOwnerOrAdminRole,
  resolveCallerActiveMembership,
} from '../lib/membership.js';
import {
  type StockHistoryExportScope,
  streamUnifiedStockHistoryExcel,
  streamUnifiedStockHistoryPdf,
} from '../lib/stock-history-export.js';
import {
  type ActualWeightUnit,
  computeEffectiveWeightKg,
  normalizeActualWeightUnit,
  roundWeightKg,
} from '../lib/stock-weights.js';

export const stockHistoryRouter = Router();

const PAGE_SIZE_DEFAULT = 10;
const ROW_BATCH_SIZE = 1000;

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must use YYYY-MM-DD format.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Date is invalid.');

const optionalFilterText = z
  .string()
  .trim()
  .max(100, 'Filter text must not exceed 100 characters.')
  .optional()
  .transform((value) => (value ? value : undefined));

const historyStatusSchema = z.enum([
  'POSTED',
  'APPROVED',
  'PENDING_APPROVAL',
  'REJECTED',
  'WITHDRAWN',
  'REVERSED',
]);

const historyTypeSchema = z.enum(['OPENING', 'INWARD', 'OUTWARD', 'REVERSAL']);
const actorRoleSchema = z.enum(['EMPLOYEE', 'OWNER_ADMIN']);
const exportFormatSchema = z.enum(['xlsx', 'pdf']);
const exportScopeSchema = z.enum([
  'STOCK_HISTORY',
  'WAREHOUSE_DETAILS',
  'COMMODITY_DETAILS',
  'EMPLOYEE_DETAILS',
]);

const stockHistoryQuerySchema = z
  .object({
    warehouseId: z.string().uuid('Invalid warehouse ID.').optional(),
    warehouseSearch: optionalFilterText,
    commodityId: z.string().uuid('Invalid commodity ID.').optional(),
    commoditySearch: optionalFilterText,
    actorUserId: z.string().uuid('Invalid user ID.').optional(),
    actorSearch: optionalFilterText,
    actorRole: actorRoleSchema.optional(),
    transactionType: historyTypeSchema.optional(),
    status: historyStatusSchema.optional(),
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    supplier: optionalFilterText,
    customer: optionalFilterText,
    exportScope: exportScopeSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(PAGE_SIZE_DEFAULT),
    offset: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  })
  .superRefine((query, context) => {
    if (query.fromDate && query.toDate && query.fromDate > query.toDate) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toDate'],
        message: 'End date must be on or after start date.',
      });
    }
  });

export type UnifiedStockHistoryStatus = z.infer<typeof historyStatusSchema>;
export type UnifiedStockHistoryType = z.infer<typeof historyTypeSchema>;
export type UnifiedStockActorRole = z.infer<typeof actorRoleSchema>;

interface StockHistoryItemDto {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction?: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg: number;
  actualWeight: number | null;
  actualWeightUnit: ActualWeightUnit | null;
  actualWeightKg: number | null;
  effectiveWeightKg: number;
  quantityKg: number;
  signedQuantityKg?: number;
  pricePerUnit: number | null;
  priceUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null;
}

interface UnifiedStockHistoryEntryDto {
  id: string;
  entrySource: 'SUBMISSION' | 'DIRECT';
  submissionId: string | null;
  transactionId: string | null;
  documentNumber: string | null;
  reversalOfDocumentNumber: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  transactionType: UnifiedStockHistoryType;
  status: UnifiedStockHistoryStatus;
  transactionDate: string;
  createdAt: string;
  actorUserId: string;
  actorRole: UnifiedStockActorRole;
  actorName: string;
  actorEmployeeCode?: string | null;
  referenceNumber: string | null;
  vehicleNumber: string | null;
  senderName: string | null;
  senderCity: string | null;
  receiverName: string | null;
  receiverCity: string | null;
  supplierName: string | null;
  customerName: string | null;
  notes: string | null;
  rejectionReason: string | null;
  updatedAt: string | null;
  editedByOwner: boolean;
  lastEditedBy: string | null;
  lastEditedByName: string | null;
  lastEditedAt: string | null;
  ownerRemark: string | null;
  verifiedAt: string | null;
  items: StockHistoryItemDto[];
}

interface StockHistoryActorOption {
  actorUserId: string;
  actorRole: UnifiedStockActorRole;
  actorName: string;
  employeeCode?: string | null;
}

interface StockTransactionRow {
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
  reverses_transaction_id: string | null;
  created_by: string;
  created_at: string;
}

interface StockLedgerEntryRow {
  id: string;
  transaction_id: string;
  warehouse_id: string;
  commodity_id: string;
  entry_type: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction?: 1 | -1;
  entered_quantity: number | string;
  entered_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bag_weight_kg: number | string | null;
  estimated_weight_kg: number | string | null;
  actual_weight: number | string | null;
  actual_weight_unit: string | null;
  actual_weight_kg: number | string | null;
  effective_weight_kg: number | string | null;
  price_per_unit: number | string | null;
  price_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null;
  quantity_kg: number | string;
  signed_quantity_kg?: number | string;
}

interface StockSubmissionRow {
  id: string;
  warehouse_id: string;
  transaction_type: 'INWARD' | 'OUTWARD';
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  transaction_date: string;
  reference_number: string | null;
  notes: string | null;
  rejection_reason: string | null;
  approved_transaction_id: string | null;
  vehicle_number: string | null;
  sender_name: string | null;
  sender_city: string | null;
  receiver_name: string | null;
  receiver_city: string | null;
  submitted_by: string;
  submitted_at: string;
  updated_at: string;
  edited_by_owner: boolean | null;
  last_edited_by: string | null;
  last_edited_at: string | null;
  owner_remark: string | null;
  verified_at: string | null;
}

interface StockSubmissionItemRow {
  id: string;
  submission_id: string;
  commodity_id: string;
  line_order: number;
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
}

function sendRouteError(res: Response, status: number, message: string, code: string): void {
  res.status(status).json({ success: false, error: { message, code } });
}

function roundKg(value: number): number {
  return roundWeightKg(value);
}

async function fetchAllRows<T>(
  fetchBatch: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string; message?: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += ROW_BATCH_SIZE) {
    const to = from + ROW_BATCH_SIZE - 1;
    const { data, error } = await fetchBatch(from, to);
    if (error) {
      const err = new Error(error.message || 'Database query failed.') as Error & { code?: string };
      err.code = error.code;
      throw err;
    }
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < ROW_BATCH_SIZE) break;
  }
  return rows;
}

async function resolveActorDirectory(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  extraActorIds: string[],
  callerIdentity?: { userId: string; fullName?: string }
): Promise<{
  actorsById: Map<string, StockHistoryActorOption>;
  actorsList: StockHistoryActorOption[];
}> {
  const [membershipsResult, invitesResult] = await Promise.all([
    userClient
      .from('business_memberships')
      .select('user_id, role, employee_code, status')
      .eq('business_id', businessId),
    userClient
      .from('business_invitations')
      .select('accepted_by, full_name')
      .eq('business_id', businessId)
      .eq('status', 'ACCEPTED'),
  ]);

  const lookupError = membershipsResult.error || invitesResult.error;
  if (lookupError) {
    const err = new Error(lookupError.message || 'Failed to resolve business members.') as Error & {
      code?: string;
    };
    err.code = lookupError.code;
    throw err;
  }

  const memberships = (membershipsResult.data || []) as Array<{
    user_id: string;
    role: string;
    employee_code: string | null;
    status: string;
  }>;

  const allUserIds = Array.from(
    new Set([
      ...memberships.map((m) => m.user_id).filter(Boolean),
      ...extraActorIds.filter(Boolean),
    ])
  );

  const profileNames = new Map<string, string>();
  for (let i = 0; i < allUserIds.length; i += 200) {
    const chunk = allUserIds.slice(i, i + 200);
    const { data: profiles, error: profileError } = await userClient
      .from('user_profiles')
      .select('id, full_name')
      .in('id', chunk);

    if (profileError) {
      const err = new Error(profileError.message || 'Failed to resolve user profiles.') as Error & {
        code?: string;
      };
      err.code = profileError.code;
      throw err;
    }

    for (const profile of (profiles || []) as Array<{ id: string; full_name: string | null }>) {
      if (profile.id && profile.full_name?.trim()) {
        profileNames.set(profile.id, profile.full_name.trim());
      }
    }
  }

  const inviteNames = new Map<string, string>();
  for (const inv of (invitesResult.data || []) as Array<{ accepted_by: string | null; full_name: string | null }>) {
    if (inv.accepted_by && inv.full_name?.trim()) {
      inviteNames.set(inv.accepted_by, inv.full_name.trim());
    }
  }

  const membershipByUser = new Map<string, { role: string; employeeCode: string | null; status: string }>();
  for (const m of memberships) {
    if (!m.user_id) continue;
    const existing = membershipByUser.get(m.user_id);
    if (!existing || m.status === 'ACTIVE') {
      membershipByUser.set(m.user_id, {
        role: (m.role || '').toUpperCase(),
        employeeCode: m.employee_code || null,
        status: m.status,
      });
    }
  }

  const actorsById = new Map<string, StockHistoryActorOption>();
  for (const uid of allUserIds) {
    const membership = membershipByUser.get(uid);
    const isEmployee = membership?.role === 'EMPLOYEE';
    const actorRole: UnifiedStockActorRole = isEmployee ? 'EMPLOYEE' : 'OWNER_ADMIN';
    const callerName =
      callerIdentity && callerIdentity.userId === uid ? callerIdentity.fullName?.trim() : undefined;
    const actorName =
      profileNames.get(uid) ||
      inviteNames.get(uid) ||
      callerName ||
      membership?.employeeCode ||
      (actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner');
    actorsById.set(uid, {
      actorUserId: uid,
      actorRole,
      actorName,
      employeeCode: membership?.employeeCode || null,
    });
  }

  const actorsList = Array.from(actorsById.values()).sort((a, b) => {
    if (a.actorRole !== b.actorRole) {
      return a.actorRole === 'OWNER_ADMIN' ? -1 : 1;
    }
    return a.actorName.localeCompare(b.actorName);
  });

  return { actorsById, actorsList };
}

type ParsedStockHistoryQuery = z.infer<typeof stockHistoryQuerySchema>;

async function loadUnifiedStockHistory(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  filters: Omit<ParsedStockHistoryQuery, 'limit' | 'offset'>,
  callerIdentity?: { userId: string; fullName?: string }
): Promise<{
  entries: UnifiedStockHistoryEntryDto[];
  actors: StockHistoryActorOption[];
}> {
  const [warehousesResult, commoditiesResult, transactions, submissions, ledgerEntries, submissionItems, editRevisionsResult] =
    await Promise.all([
      userClient
        .from('warehouses')
        .select('id, name, warehouse_code')
        .eq('business_id', businessId),
      userClient
        .from('business_commodities')
        .select('id, name')
        .eq('business_id', businessId),
      fetchAllRows<StockTransactionRow>((from, to) => {
        let q = userClient
          .from('stock_transactions')
          .select(
            'id, warehouse_id, document_number, transaction_type, status, transaction_date, reference_number, notes, vehicle_number, sender_name, sender_city, receiver_name, receiver_city, reverses_transaction_id, created_by, created_at'
          )
          .eq('business_id', businessId)
          .in('status', ['POSTED', 'REVERSED'])
          .order('transaction_date', { ascending: false })
          .order('created_at', { ascending: false })
          .range(from, to);
        if (filters.warehouseId) q = q.eq('warehouse_id', filters.warehouseId);
        if (filters.fromDate) q = q.gte('transaction_date', filters.fromDate);
        if (filters.toDate) q = q.lte('transaction_date', filters.toDate);
        return q;
      }),
      fetchAllRows<StockSubmissionRow>((from, to) => {
        let q = userClient
          .from('stock_transaction_submissions')
          .select(
            'id, warehouse_id, transaction_type, status, transaction_date, reference_number, notes, rejection_reason, approved_transaction_id, vehicle_number, sender_name, sender_city, receiver_name, receiver_city, submitted_by, submitted_at, updated_at, edited_by_owner, last_edited_by, last_edited_at, owner_remark, verified_at'
          )
          .eq('business_id', businessId)
          .order('transaction_date', { ascending: false })
          .order('submitted_at', { ascending: false })
          .range(from, to);
        if (filters.warehouseId) q = q.eq('warehouse_id', filters.warehouseId);
        if (filters.fromDate) q = q.gte('transaction_date', filters.fromDate);
        if (filters.toDate) q = q.lte('transaction_date', filters.toDate);
        return q;
      }),
      fetchAllRows<StockLedgerEntryRow>((from, to) => {
        let q = userClient
          .from('stock_ledger_entries')
          .select(
            'id, transaction_id, warehouse_id, commodity_id, entry_type, direction, entered_quantity, entered_unit, bag_weight_kg, estimated_weight_kg, actual_weight, actual_weight_unit, actual_weight_kg, effective_weight_kg, price_per_unit, price_unit, quantity_kg, signed_quantity_kg'
          )
          .eq('business_id', businessId)
          .order('created_at', { ascending: true })
          .range(from, to);
        if (filters.warehouseId) q = q.eq('warehouse_id', filters.warehouseId);
        return q;
      }),
      fetchAllRows<StockSubmissionItemRow>((from, to) => {
        let q = userClient
          .from('stock_transaction_submission_items')
          .select(
            'id, submission_id, commodity_id, line_order, entered_quantity, entered_unit, bag_weight_kg, estimated_weight_kg, actual_weight, actual_weight_unit, actual_weight_kg, effective_weight_kg, price_per_unit, price_unit'
          )
          .eq('business_id', businessId)
          .order('line_order', { ascending: true })
          .range(from, to);
        if (filters.warehouseId) q = q.eq('warehouse_id', filters.warehouseId);
        return q;
      }),
      userClient
        .from('stock_submission_edit_revisions')
        .select('superseded_transaction_id, reversal_transaction_id')
        .eq('business_id', businessId),
    ]);

  const metaError = warehousesResult.error || commoditiesResult.error;
  if (metaError) {
    const err = new Error(metaError.message || 'Failed to load stock metadata.') as Error & {
      code?: string;
    };
    err.code = metaError.code;
    throw err;
  }

  const warehouseMap = new Map(
    ((warehousesResult.data || []) as Array<{ id: string; name: string; warehouse_code: string }>).map(
      (wh) => [wh.id, wh]
    )
  );
  const commodityMap = new Map(
    ((commoditiesResult.data || []) as Array<{ id: string; name: string }>).map((c) => [c.id, c.name])
  );

  const txById = new Map<string, StockTransactionRow>();
  for (const tx of transactions) {
    txById.set(tx.id, tx);
  }

  // If reversing transactions exist outside the date/warehouse filter, also inspect txMap cleanly.
  const reversalIdsToFetch = Array.from(
    new Set(
      transactions
        .map((tx) => tx.reverses_transaction_id)
        .filter((id): id is string => Boolean(id && !txById.has(id)))
    )
  );
  if (reversalIdsToFetch.length > 0) {
    const { data: extraOriginals } = await userClient
      .from('stock_transactions')
      .select(
        'id, warehouse_id, document_number, transaction_type, status, transaction_date, reference_number, notes, vehicle_number, sender_name, sender_city, receiver_name, receiver_city, reverses_transaction_id, created_by, created_at'
      )
      .eq('business_id', businessId)
      .in('id', reversalIdsToFetch);
    for (const original of (extraOriginals || []) as StockTransactionRow[]) {
      txById.set(original.id, original);
    }
  }

  const ledgerEntriesByTx = new Map<string, StockHistoryItemDto[]>();
  for (const entry of ledgerEntries) {
    const list = ledgerEntriesByTx.get(entry.transaction_id) || [];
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
      effectiveWeightKg: roundKg(Number(entry.effective_weight_kg ?? entry.quantity_kg)),
    });
    list.push({
      id: entry.id,
      commodityId: entry.commodity_id,
      commodityName: commodityMap.get(entry.commodity_id) || 'Commodity',
      entryType: entry.entry_type,
      direction: entry.direction === -1 ? -1 : 1,
      enteredQuantity,
      enteredUnit: entry.entered_unit,
      bagWeightKg,
      estimatedWeightKg: weights.estimatedWeightKg,
      actualWeight: weights.actualWeight,
      actualWeightUnit: weights.actualWeightUnit,
      actualWeightKg: weights.actualWeightKg,
      effectiveWeightKg: weights.effectiveWeightKg,
      quantityKg: weights.effectiveWeightKg,
      signedQuantityKg:
        entry.signed_quantity_kg !== undefined
          ? roundKg(Number(entry.signed_quantity_kg))
          : (entry.direction === -1 ? -1 : 1) * weights.effectiveWeightKg,
      pricePerUnit: entry.price_per_unit === null ? null : Number(entry.price_per_unit),
      priceUnit: entry.price_unit,
    });
    ledgerEntriesByTx.set(entry.transaction_id, list);
  }

  const submissionItemsBySub = new Map<string, StockHistoryItemDto[]>();
  for (const item of submissionItems) {
    const list = submissionItemsBySub.get(item.submission_id) || [];
    const enteredQuantity = Number(item.entered_quantity);
    const bagWeightKg = item.bag_weight_kg === null ? null : Number(item.bag_weight_kg);
    const weights = computeEffectiveWeightKg({
      enteredQuantity,
      enteredUnit: item.entered_unit,
      bagWeightKg,
      actualWeight: item.actual_weight === undefined || item.actual_weight === null ? null : Number(item.actual_weight),
      actualWeightUnit: normalizeActualWeightUnit(item.actual_weight_unit),
      estimatedWeightKg: item.estimated_weight_kg === undefined || item.estimated_weight_kg === null ? null : Number(item.estimated_weight_kg),
      actualWeightKg: item.actual_weight_kg === undefined || item.actual_weight_kg === null ? null : Number(item.actual_weight_kg),
      effectiveWeightKg: item.effective_weight_kg === undefined || item.effective_weight_kg === null ? null : Number(item.effective_weight_kg),
    });
    list.push({
      id: item.id,
      commodityId: item.commodity_id,
      commodityName: commodityMap.get(item.commodity_id) || 'Commodity',
      entryType: 'INWARD',
      enteredQuantity,
      enteredUnit: item.entered_unit,
      bagWeightKg,
      estimatedWeightKg: weights.estimatedWeightKg,
      actualWeight: weights.actualWeight,
      actualWeightUnit: weights.actualWeightUnit,
      actualWeightKg: weights.actualWeightKg,
      effectiveWeightKg: weights.effectiveWeightKg,
      quantityKg: weights.effectiveWeightKg,
      pricePerUnit: item.price_per_unit === null ? null : Number(item.price_per_unit),
      priceUnit: item.price_unit,
    });
    submissionItemsBySub.set(item.submission_id, list);
  }

  const actorIds = Array.from(
    new Set([
      ...submissions.map((sub) => sub.submitted_by),
      ...submissions
        .map((sub) => sub.last_edited_by)
        .filter((id): id is string => Boolean(id)),
      ...transactions.map((tx) => tx.created_by),
    ])
  );
  const { actorsById, actorsList } = await resolveActorDirectory(
    userClient,
    businessId,
    actorIds,
    callerIdentity
  );

  const supersededTxIds = new Set<string>();
  if (!editRevisionsResult.error && editRevisionsResult.data) {
    for (const rev of editRevisionsResult.data as Array<{
      superseded_transaction_id: string;
      reversal_transaction_id: string;
    }>) {
      if (rev.superseded_transaction_id) supersededTxIds.add(rev.superseded_transaction_id);
      if (rev.reversal_transaction_id) supersededTxIds.add(rev.reversal_transaction_id);
    }
  }

  const approvedTxIds = new Set<string>();
  const unified: UnifiedStockHistoryEntryDto[] = [];

  for (const sub of submissions) {
    const approvedTx = sub.approved_transaction_id ? txById.get(sub.approved_transaction_id) : undefined;
    if (sub.approved_transaction_id) {
      approvedTxIds.add(sub.approved_transaction_id);
    }

    const wh = warehouseMap.get(sub.warehouse_id);
    const actorInfo = actorsById.get(sub.submitted_by);
    const rawItems =
      (approvedTx && ledgerEntriesByTx.get(approvedTx.id)) ||
      (submissionItemsBySub.get(sub.id) || []).map((item) => ({
        ...item,
        entryType: sub.transaction_type,
      }));

    const resolvedStatus: UnifiedStockHistoryStatus =
      approvedTx?.status === 'REVERSED' ? 'REVERSED' : sub.status;

    const senderName = approvedTx?.sender_name ?? sub.sender_name;
    const receiverName = approvedTx?.receiver_name ?? sub.receiver_name;

    unified.push({
      id: `sub:${sub.id}`,
      entrySource: 'SUBMISSION',
      submissionId: sub.id,
      transactionId: approvedTx?.id || sub.approved_transaction_id || null,
      documentNumber: approvedTx?.document_number || null,
      reversalOfDocumentNumber: null,
      warehouseId: sub.warehouse_id,
      warehouseName: wh?.name || 'Warehouse',
      warehouseCode: wh?.warehouse_code || '',
      transactionType: sub.transaction_type,
      status: resolvedStatus,
      transactionDate: sub.transaction_date,
      createdAt: sub.submitted_at,
      actorUserId: sub.submitted_by,
      actorRole: actorInfo?.actorRole === 'OWNER_ADMIN' ? 'OWNER_ADMIN' : 'EMPLOYEE',
      actorName: actorInfo?.actorName || 'Employee',
      actorEmployeeCode: actorInfo?.employeeCode || null,
      referenceNumber: sub.reference_number,
      vehicleNumber: approvedTx?.vehicle_number ?? sub.vehicle_number,
      senderName,
      senderCity: approvedTx?.sender_city ?? sub.sender_city,
      receiverName,
      receiverCity: approvedTx?.receiver_city ?? sub.receiver_city,
      supplierName: sub.transaction_type === 'INWARD' ? senderName : null,
      customerName: sub.transaction_type === 'OUTWARD' ? receiverName : null,
      notes: sub.notes,
      rejectionReason: sub.rejection_reason,
      updatedAt: sub.updated_at || null,
      editedByOwner: Boolean(sub.edited_by_owner),
      lastEditedBy: sub.last_edited_by || null,
      lastEditedByName: sub.last_edited_by
        ? actorsById.get(sub.last_edited_by)?.actorName || 'Owner'
        : null,
      lastEditedAt: sub.last_edited_at || null,
      ownerRemark: sub.owner_remark || null,
      verifiedAt: sub.verified_at || approvedTx?.created_at || null,
      items: rawItems,
    });
  }

  for (const tx of transactions) {
    if (approvedTxIds.has(tx.id) || supersededTxIds.has(tx.id)) continue;

    const wh = warehouseMap.get(tx.warehouse_id);
    const actorInfo = actorsById.get(tx.created_by);
    const original = tx.reverses_transaction_id ? txById.get(tx.reverses_transaction_id) : undefined;

    const supplierName =
      tx.transaction_type === 'INWARD'
        ? tx.sender_name
        : tx.transaction_type === 'REVERSAL' && original?.transaction_type === 'INWARD'
          ? tx.receiver_name || original.sender_name || tx.sender_name
          : null;
    const customerName =
      tx.transaction_type === 'OUTWARD'
        ? tx.receiver_name
        : tx.transaction_type === 'REVERSAL' && original?.transaction_type === 'OUTWARD'
          ? tx.sender_name || original.receiver_name || tx.receiver_name
          : null;

    unified.push({
      id: `tx:${tx.id}`,
      entrySource: 'DIRECT',
      submissionId: null,
      transactionId: tx.id,
      documentNumber: tx.document_number,
      reversalOfDocumentNumber: original?.document_number || null,
      warehouseId: tx.warehouse_id,
      warehouseName: wh?.name || 'Warehouse',
      warehouseCode: wh?.warehouse_code || '',
      transactionType: tx.transaction_type,
      status: tx.status,
      transactionDate: tx.transaction_date,
      createdAt: tx.created_at,
      actorUserId: tx.created_by,
      actorRole: actorInfo?.actorRole || 'OWNER_ADMIN',
      actorName: actorInfo?.actorName || 'Owner',
      actorEmployeeCode: actorInfo?.employeeCode || null,
      referenceNumber: tx.reference_number,
      vehicleNumber: tx.vehicle_number,
      senderName: tx.sender_name,
      senderCity: tx.sender_city,
      receiverName: tx.receiver_name,
      receiverCity: tx.receiver_city,
      supplierName,
      customerName,
      notes: tx.notes,
      rejectionReason: null,
      updatedAt: null,
      editedByOwner: false,
      lastEditedBy: null,
      lastEditedByName: null,
      lastEditedAt: null,
      ownerRemark: null,
      verifiedAt: null,
      items: ledgerEntriesByTx.get(tx.id) || [],
    });
  }

  unified.sort((a, b) => {
    if (a.transactionDate !== b.transactionDate) {
      return b.transactionDate.localeCompare(a.transactionDate);
    }
    if (a.createdAt !== b.createdAt) {
      return b.createdAt.localeCompare(a.createdAt);
    }
    return b.id.localeCompare(a.id);
  });

  const supplierFilter = filters.supplier?.toLowerCase();
  const customerFilter = filters.customer?.toLowerCase();
  const warehouseSearchFilter = filters.warehouseSearch?.toLowerCase();
  const commoditySearchFilter = filters.commoditySearch?.toLowerCase();
  const actorSearchFilter = filters.actorSearch?.toLowerCase();

  const filtered = unified.filter((entry) => {
    if (warehouseSearchFilter) {
      const warehouseTarget = `${entry.warehouseName} ${entry.warehouseCode}`.toLowerCase();
      if (!warehouseTarget.includes(warehouseSearchFilter)) return false;
    }
    if (filters.actorUserId && entry.actorUserId !== filters.actorUserId) return false;
    if (actorSearchFilter) {
      const roleText = entry.actorRole === 'EMPLOYEE' ? 'employee' : 'owner';
      const actorTarget = `${entry.actorName} ${roleText}`.toLowerCase();
      if (!actorTarget.includes(actorSearchFilter)) return false;
    }
    if (filters.actorRole && entry.actorRole !== filters.actorRole) return false;
    if (filters.transactionType && entry.transactionType !== filters.transactionType) return false;
    if (filters.status && entry.status !== filters.status) return false;
    if (filters.commodityId && !entry.items.some((item) => item.commodityId === filters.commodityId)) {
      return false;
    }
    if (
      commoditySearchFilter &&
      !entry.items.some((item) => item.commodityName.toLowerCase().includes(commoditySearchFilter))
    ) {
      return false;
    }
    if (supplierFilter && !(entry.supplierName || '').toLowerCase().includes(supplierFilter)) {
      return false;
    }
    if (customerFilter && !(entry.customerName || '').toLowerCase().includes(customerFilter)) {
      return false;
    }
    return true;
  });

  return { entries: filtered, actors: actorsList };
}

function formatExportStatus(status: UnifiedStockHistoryStatus): string {
  switch (status) {
    case 'POSTED':
      return 'Posted (Direct)';
    case 'APPROVED':
      return 'Approved';
    case 'PENDING_APPROVAL':
      return 'Pending approval';
    case 'REJECTED':
      return 'Rejected';
    case 'WITHDRAWN':
      return 'Withdrawn';
    case 'REVERSED':
      return 'Reversed';
  }
}

async function resolveExportContextAndFilters(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  filters: Omit<ParsedStockHistoryQuery, 'limit' | 'offset'>,
  actors: StockHistoryActorOption[],
  exportScope: StockHistoryExportScope
): Promise<{
  filterLabels: string[];
  scopeSubject: { label: string; value: string } | null;
}> {
  const labels: string[] = [];
  let scopeSubject: { label: string; value: string } | null = null;

  if (filters.warehouseId) {
    const { data } = await userClient
      .from('warehouses')
      .select('name, warehouse_code')
      .eq('business_id', businessId)
      .eq('id', filters.warehouseId)
      .maybeSingle();
    const warehouseDisplay = data?.name
      ? `${data.name}${data.warehouse_code ? ` (${data.warehouse_code})` : ''}`
      : 'Selected warehouse';
    if (exportScope === 'WAREHOUSE_DETAILS') {
      scopeSubject = { label: 'Warehouse', value: warehouseDisplay };
    } else {
      labels.push(`Warehouse: ${warehouseDisplay}`);
    }
  } else if (filters.warehouseSearch) {
    labels.push(`Warehouse: ${filters.warehouseSearch}`);
  }

  if (filters.commodityId) {
    const { data } = await userClient
      .from('business_commodities')
      .select('name')
      .eq('business_id', businessId)
      .eq('id', filters.commodityId)
      .maybeSingle();
    const commodityDisplay = data?.name || 'Selected commodity';
    if (exportScope === 'COMMODITY_DETAILS') {
      scopeSubject = { label: 'Commodity', value: commodityDisplay };
    } else {
      labels.push(`Commodity: ${commodityDisplay}`);
    }
  } else if (filters.commoditySearch) {
    labels.push(`Commodity: ${filters.commoditySearch}`);
  }

  if (filters.actorUserId) {
    const match = actors.find((a) => a.actorUserId === filters.actorUserId);
    const actorDisplay = match
      ? `${match.actorName}${match.employeeCode ? ` (${match.employeeCode})` : ''}`
      : 'Selected user';
    if (exportScope === 'EMPLOYEE_DETAILS') {
      scopeSubject = { label: 'Employee', value: actorDisplay };
    } else {
      labels.push(`Entered By: ${actorDisplay}`);
    }
  } else if (filters.actorSearch) {
    labels.push(`Entered By: ${filters.actorSearch}`);
  }

  if (filters.actorRole) {
    labels.push(`Role: ${filters.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner'}`);
  }
  if (filters.transactionType) {
    labels.push(`Type: ${filters.transactionType}`);
  }
  if (filters.status) {
    labels.push(`Status: ${formatExportStatus(filters.status)}`);
  }
  if (filters.fromDate || filters.toDate) {
    labels.push(`Date range: ${filters.fromDate || 'Any'} to ${filters.toDate || 'Any'}`);
  }
  if (filters.supplier) labels.push(`Supplier: ${filters.supplier}`);
  if (filters.customer) labels.push(`Customer: ${filters.customer}`);

  return { filterLabels: labels, scopeSubject };
}

stockHistoryRouter.get(
  '/history',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const token = req.token;
    const userId = req.user?.id;
    if (!token || !userId) {
      sendRouteError(res, 401, 'Authentication token missing.', 'UNAUTHORIZED');
      return;
    }

    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;
    if (!isOwnerOrAdminRole(membership.role)) {
      sendRouteError(res, 403, 'Only OWNER and ADMIN members can view stock history.', 'FORBIDDEN');
      return;
    }

    const parsed = stockHistoryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendRouteError(
        res,
        400,
        parsed.error.issues[0]?.message || 'Invalid stock history filters.',
        'VALIDATION_ERROR'
      );
      return;
    }

    const { limit, offset, ...filters } = parsed.data;
    const userClient = createUserSupabaseClient(token);
    const callerFullName =
      (typeof req.user?.rawUser?.user_metadata?.full_name === 'string' &&
        req.user.rawUser.user_metadata.full_name.trim()) ||
      (typeof req.user?.rawUser?.user_metadata?.name === 'string' &&
        req.user.rawUser.user_metadata.name.trim()) ||
      req.user?.email ||
      undefined;

    try {
      const { entries, actors } = await loadUnifiedStockHistory(
        userClient,
        membership.businessId,
        filters,
        { userId, fullName: callerFullName }
      );
      const total = entries.length;
      const pageEntries = entries.slice(offset, offset + limit);

      res.status(200).json({
        success: true,
        data: {
          entries: pageEntries,
          actors,
          pagination: { limit, offset, total },
        },
      });
    } catch (error) {
      console.error('[Stock History Route] Failed to load unified stock history:', error);
      const code = (error as Error & { code?: string }).code;
      sendRouteError(
        res,
        code === '42501' ? 403 : 500,
        error instanceof Error ? error.message : 'Failed to load stock history.',
        code || 'STOCK_HISTORY_FAILED'
      );
    }
  }
);

stockHistoryRouter.get(
  '/history/export',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const token = req.token;
    const userId = req.user?.id;
    if (!token || !userId) {
      sendRouteError(res, 401, 'Authentication token missing.', 'UNAUTHORIZED');
      return;
    }

    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;
    if (!isOwnerOrAdminRole(membership.role)) {
      sendRouteError(res, 403, 'Only OWNER and ADMIN members can export stock history.', 'FORBIDDEN');
      return;
    }

    const parsed = stockHistoryQuerySchema.safeParse(req.query);
    const formatResult = exportFormatSchema.safeParse(req.query.format);
    if (!parsed.success || !formatResult.success) {
      sendRouteError(
        res,
        400,
        parsed.success
          ? 'Invalid export format. Use xlsx or pdf.'
          : parsed.error.issues[0]?.message || 'Invalid stock history export filters.',
        'VALIDATION_ERROR'
      );
      return;
    }

    const { limit: _limit, offset: _offset, exportScope, ...filters } = parsed.data;
    const resolvedScope: StockHistoryExportScope = exportScope || 'STOCK_HISTORY';
    const userClient = createUserSupabaseClient(token);
    const callerFullName =
      (typeof req.user?.rawUser?.user_metadata?.full_name === 'string' &&
        req.user.rawUser.user_metadata.full_name.trim()) ||
      (typeof req.user?.rawUser?.user_metadata?.name === 'string' &&
        req.user.rawUser.user_metadata.name.trim()) ||
      req.user?.email ||
      undefined;

    try {
      const [{ entries, actors }, businessResult] = await Promise.all([
        loadUnifiedStockHistory(userClient, membership.businessId, filters, {
          userId,
          fullName: callerFullName,
        }),
        userClient
          .from('businesses')
          .select('name')
          .eq('id', membership.businessId)
          .maybeSingle(),
      ]);

      const generatedAt = new Date().toISOString();
      const exportDate = generatedAt.slice(0, 10);
      const { filterLabels, scopeSubject } = await resolveExportContextAndFilters(
        userClient,
        membership.businessId,
        filters,
        actors,
        resolvedScope
      );
      const exportContext = {
        entries,
        businessName: businessResult.data?.name || 'DhaanyaOS Business',
        exportScope: resolvedScope,
        scopeSubject,
        filterLabels,
        commodityFilterId: filters.commodityId,
        commoditySearch: filters.commoditySearch,
        hasExplicitStatusFilter: Boolean(filters.status),
        generatedAt,
      };

      if (formatResult.data === 'xlsx') {
        await streamUnifiedStockHistoryExcel(
          res,
          exportContext,
          `stock-history-${exportDate}.xlsx`
        );
      } else {
        streamUnifiedStockHistoryPdf(
          res,
          exportContext,
          `stock-history-${exportDate}.pdf`
        );
      }
    } catch (error) {
      console.error('[Stock History Route] Failed to export stock history:', error);
      if (res.headersSent) {
        res.destroy(error instanceof Error ? error : undefined);
        return;
      }
      const code = (error as Error & { code?: string }).code;
      sendRouteError(
        res,
        code === '42501' ? 403 : 500,
        error instanceof Error ? error.message : 'Failed to export stock history.',
        code || 'STOCK_HISTORY_EXPORT_FAILED'
      );
    }
  }
);
