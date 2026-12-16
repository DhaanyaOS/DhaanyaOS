import { createRequire } from 'node:module';
import { Router, Request, Response } from 'express';
import ExcelJS from 'exceljs';
import PdfPrinter from 'pdfmake';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';
import {
  isOwnerOrAdminRole,
  resolveCallerActiveMembership,
} from '../lib/membership.js';

export const stockHistoryRouter = Router();

const PAGE_SIZE_DEFAULT = 10;
const ROW_BATCH_SIZE = 1000;
const require = createRequire(import.meta.url);
const pdfVirtualFonts: Record<string, string> = require('pdfmake/build/vfs_fonts.js');

const pdfPrinter = new PdfPrinter({
  Roboto: {
    normal: Buffer.from(pdfVirtualFonts['Roboto-Regular.ttf'], 'base64'),
    bold: Buffer.from(pdfVirtualFonts['Roboto-Medium.ttf'], 'base64'),
    italics: Buffer.from(pdfVirtualFonts['Roboto-Italic.ttf'], 'base64'),
    bolditalics: Buffer.from(pdfVirtualFonts['Roboto-MediumItalic.ttf'], 'base64'),
  },
});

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
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  quantityKg: number;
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
  items: StockHistoryItemDto[];
}

interface StockHistoryActorOption {
  actorUserId: string;
  actorRole: UnifiedStockActorRole;
  actorName: string;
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
  entered_quantity: number | string;
  entered_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bag_weight_kg: number | string | null;
  price_per_unit: number | string | null;
  price_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null;
  quantity_kg: number | string;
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
}

interface StockSubmissionItemRow {
  id: string;
  submission_id: string;
  commodity_id: string;
  line_order: number;
  entered_quantity: number | string;
  entered_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bag_weight_kg: number | string | null;
  price_per_unit: number | string | null;
  price_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null;
}

function sendRouteError(res: Response, status: number, message: string, code: string): void {
  res.status(status).json({ success: false, error: { message, code } });
}

function roundKg(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function computeNormalizedKg(
  enteredQuantity: number,
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG',
  bagWeightKg: number | null
): number {
  const factor =
    enteredUnit === 'KG'
      ? 1
      : enteredUnit === 'QUINTAL'
        ? 100
        : enteredUnit === 'METRIC_TONNE'
          ? 1000
          : bagWeightKg || 0;
  return roundKg(enteredQuantity * factor);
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
      (actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin');
    actorsById.set(uid, { actorUserId: uid, actorRole, actorName });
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
  const [warehousesResult, commoditiesResult, transactions, submissions, ledgerEntries, submissionItems] =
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
            'id, warehouse_id, transaction_type, status, transaction_date, reference_number, notes, rejection_reason, approved_transaction_id, vehicle_number, sender_name, sender_city, receiver_name, receiver_city, submitted_by, submitted_at'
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
            'id, transaction_id, warehouse_id, commodity_id, entry_type, entered_quantity, entered_unit, bag_weight_kg, price_per_unit, price_unit, quantity_kg'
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
            'id, submission_id, commodity_id, line_order, entered_quantity, entered_unit, bag_weight_kg, price_per_unit, price_unit'
          )
          .eq('business_id', businessId)
          .order('line_order', { ascending: true })
          .range(from, to);
        if (filters.warehouseId) q = q.eq('warehouse_id', filters.warehouseId);
        return q;
      }),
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
    list.push({
      id: entry.id,
      commodityId: entry.commodity_id,
      commodityName: commodityMap.get(entry.commodity_id) || 'Commodity',
      entryType: entry.entry_type,
      enteredQuantity: Number(entry.entered_quantity),
      enteredUnit: entry.entered_unit,
      bagWeightKg: entry.bag_weight_kg === null ? null : Number(entry.bag_weight_kg),
      quantityKg: roundKg(Number(entry.quantity_kg)),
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
    list.push({
      id: item.id,
      commodityId: item.commodity_id,
      commodityName: commodityMap.get(item.commodity_id) || 'Commodity',
      entryType: 'INWARD',
      enteredQuantity,
      enteredUnit: item.entered_unit,
      bagWeightKg,
      quantityKg: computeNormalizedKg(enteredQuantity, item.entered_unit, bagWeightKg),
      pricePerUnit: item.price_per_unit === null ? null : Number(item.price_per_unit),
      priceUnit: item.price_unit,
    });
    submissionItemsBySub.set(item.submission_id, list);
  }

  const actorIds = Array.from(
    new Set([
      ...submissions.map((sub) => sub.submitted_by),
      ...transactions.map((tx) => tx.created_by),
    ])
  );
  const { actorsById, actorsList } = await resolveActorDirectory(
    userClient,
    businessId,
    actorIds,
    callerIdentity
  );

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
      items: rawItems,
    });
  }

  for (const tx of transactions) {
    if (approvedTxIds.has(tx.id)) continue;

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
      actorName: actorInfo?.actorName || 'Owner / Admin',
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
      const roleText = entry.actorRole === 'EMPLOYEE' ? 'employee' : 'owner / admin';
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

const EXPORT_HEADERS = [
  'Date',
  'Doc / Entry',
  'Warehouse',
  'Type',
  'Status',
  'Entered By',
  'Commodity',
  'Quantity',
  'Unit',
  'Norm. (kg)',
  'Supplier / Customer',
  'Vehicle / Ref',
];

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

function formatExportType(entry: UnifiedStockHistoryEntryDto): string {
  if (entry.transactionType === 'OPENING') return 'Opening balance';
  if (entry.transactionType === 'REVERSAL') {
    return entry.reversalOfDocumentNumber ? `Reversal (${entry.reversalOfDocumentNumber})` : 'Reversal';
  }
  return entry.transactionType === 'INWARD' ? 'Inward' : 'Outward';
}

function buildExportRows(
  entries: UnifiedStockHistoryEntryDto[]
): Array<Array<string | number | Date>> {
  return entries.flatMap((entry) => {
    const items = entry.items.length > 0 ? entry.items : [null];
    const party = entry.supplierName || entry.customerName || '';
    const vehicleOrRef = [entry.vehicleNumber, entry.referenceNumber].filter(Boolean).join(' / ');
    const roleLabel = entry.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin';
    const isGenericActorName =
      entry.actorName.trim().toLowerCase() === roleLabel.toLowerCase() ||
      entry.actorName.trim().toLowerCase() === 'owner/admin';
    const actorDisplay = isGenericActorName
      ? entry.actorName
      : `${entry.actorName} (${roleLabel})`;
    const docLabel = entry.documentNumber || (entry.entrySource === 'SUBMISSION' ? 'Submission' : '');

    return items.map((item) => [
      new Date(`${entry.transactionDate}T00:00:00.000Z`),
      docLabel,
      entry.warehouseName,
      formatExportType(entry),
      formatExportStatus(entry.status),
      actorDisplay,
      item?.commodityName || '',
      item?.enteredQuantity ?? '',
      item?.enteredUnit || '',
      item?.quantityKg ?? '',
      party,
      vehicleOrRef,
    ]);
  });
}

async function resolveExportFilterLabels(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  filters: Omit<ParsedStockHistoryQuery, 'limit' | 'offset'>,
  actors: StockHistoryActorOption[]
): Promise<string[]> {
  const labels: string[] = [];

  if (filters.warehouseId) {
    const { data } = await userClient
      .from('warehouses')
      .select('name')
      .eq('business_id', businessId)
      .eq('id', filters.warehouseId)
      .maybeSingle();
    labels.push(`Warehouse: ${data?.name || 'Selected warehouse'}`);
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
    labels.push(`Commodity: ${data?.name || 'Selected commodity'}`);
  } else if (filters.commoditySearch) {
    labels.push(`Commodity: ${filters.commoditySearch}`);
  }
  if (filters.actorUserId) {
    const match = actors.find((a) => a.actorUserId === filters.actorUserId);
    labels.push(`Entered By: ${match?.actorName || 'Selected user'}`);
  } else if (filters.actorSearch) {
    labels.push(`Entered By: ${filters.actorSearch}`);
  }
  if (filters.actorRole) {
    labels.push(`Role: ${filters.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin'}`);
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

  return labels;
}

function setExportDisposition(res: Response, exportDate: string, format: 'xlsx' | 'pdf'): void {
  const filename = `stock-history-${exportDate}.${format}`;
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
}

async function streamExcelExport(
  res: Response,
  entries: UnifiedStockHistoryEntryDto[],
  exportDate: string
): Promise<void> {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  setExportDisposition(res, exportDate, 'xlsx');

  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: res,
    useStyles: true,
    useSharedStrings: true,
  });
  const worksheet = workbook.addWorksheet('Stock History');
  worksheet.columns = [
    { header: EXPORT_HEADERS[0], key: 'date', width: 14, style: { numFmt: 'dd-mmm-yyyy' } },
    { header: EXPORT_HEADERS[1], key: 'doc', width: 16 },
    { header: EXPORT_HEADERS[2], key: 'warehouse', width: 22 },
    { header: EXPORT_HEADERS[3], key: 'type', width: 16 },
    { header: EXPORT_HEADERS[4], key: 'status', width: 18 },
    { header: EXPORT_HEADERS[5], key: 'actor', width: 26 },
    { header: EXPORT_HEADERS[6], key: 'commodity', width: 22 },
    { header: EXPORT_HEADERS[7], key: 'quantity', width: 14, style: { numFmt: '#,##0.###' } },
    { header: EXPORT_HEADERS[8], key: 'unit', width: 14 },
    { header: EXPORT_HEADERS[9], key: 'normKg', width: 14, style: { numFmt: '#,##0.###' } },
    { header: EXPORT_HEADERS[10], key: 'party', width: 26 },
    { header: EXPORT_HEADERS[11], key: 'vehicleRef', width: 22 },
  ];
  worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15548A' } };
  worksheet.getRow(1).commit();

  for (const rowValues of buildExportRows(entries)) {
    worksheet.addRow(rowValues).commit();
  }

  worksheet.commit();
  await workbook.commit();
}

function streamPdfExport(
  res: Response,
  entries: UnifiedStockHistoryEntryDto[],
  businessName: string,
  filterLabels: string[],
  generatedAt: string,
  exportDate: string
): void {
  const bodyRows: string[][] = [
    EXPORT_HEADERS,
    ...buildExportRows(entries).map((row) =>
      row.map((value, index) =>
        index === 0 && value instanceof Date ? value.toISOString().slice(0, 10) : String(value)
      )
    ),
  ];

  const definition = {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [20, 28, 20, 28],
    defaultStyle: { font: 'Roboto', fontSize: 6.5 },
    content: [
      { text: 'Stock Entry History', style: 'title' },
      { text: `Business: ${businessName}`, style: 'subtitle' },
      {
        text: `Filters: ${filterLabels.length > 0 ? filterLabels.join(' | ') : 'None (All Entries)'}`,
        style: 'metadata',
      },
      {
        text: `Total Entries: ${entries.length}   |   Generated: ${generatedAt}`,
        style: 'metadata',
      },
      {
        table: {
          headerRows: 1,
          widths: [46, 46, 62, 42, 50, 66, 66, 42, 38, 48, 86, 64],
          body: bodyRows,
        },
        layout: 'lightHorizontalLines',
      },
    ],
    styles: {
      title: { fontSize: 13, bold: true, color: '#15548A', margin: [0, 0, 0, 4] },
      subtitle: { fontSize: 8.5, bold: true, color: '#334155', margin: [0, 0, 0, 3] },
      metadata: { fontSize: 7, color: '#64748B', margin: [0, 0, 0, 6] },
    },
  } satisfies Parameters<PdfPrinter['createPdfKitDocument']>[0];

  res.setHeader('Content-Type', 'application/pdf');
  setExportDisposition(res, exportDate, 'pdf');
  const document = pdfPrinter.createPdfKitDocument(definition);
  document.on('error', (error: Error) => {
    console.error('[Stock History Route] PDF stream failed:', error);
    res.destroy(error);
  });
  document.pipe(res);
  document.end();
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

    const { limit: _limit, offset: _offset, ...filters } = parsed.data;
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

      if (formatResult.data === 'xlsx') {
        await streamExcelExport(res, entries, exportDate);
      } else {
        const filterLabels = await resolveExportFilterLabels(
          userClient,
          membership.businessId,
          filters,
          actors
        );
        streamPdfExport(
          res,
          entries,
          businessResult.data?.name || 'DhaanyaOS Business',
          filterLabels,
          generatedAt,
          exportDate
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
