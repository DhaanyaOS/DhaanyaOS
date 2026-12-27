import { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from './supabase.js';
import { scrubPii } from './pii-scrubber.js';
import { getActiveSupportContext } from './support-context.js';
import {
  type ActualWeightUnit,
  computeEffectiveWeightKg,
  normalizeActualWeightUnit,
  roundWeightKg,
} from './stock-weights.js';
import {
  buildLiveCurrentPeriodWindow,
  buildReportSlug,
  enumerateDueScheduledPeriods,
  formatIstTimestamp,
  parseReportSlug,
  REPORT_FREQUENCIES,
  ReportFrequency,
  ReportPeriodWindow,
  ReportTriggerSource,
  toIstParts,
} from './stock-reports-schedule.js';

const ROW_BATCH_SIZE = 1000;

export type MovementSourceType = 'APPROVED_MOVEMENT' | 'OWNER_DIRECT_ENTRY' | 'REVERSAL';

export interface StockReportMovementItem {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg: number;
  actualWeight: number | null;
  actualWeightUnit: ActualWeightUnit | null;
  actualWeightKg: number | null;
  effectiveWeightKg: number;
  quantityKg: number;
  signedQuantityKg: number;
  pricePerUnit: number | null;
  priceUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null;
  lineTotalPrice: number | null;
}

export interface StockReportMovement {
  transactionId: string;
  documentNumber: string;
  source: MovementSourceType;
  submissionId: string | null;
  submittedAtUtc: string | null;
  submittedAtIst: string | null;
  reversalOfDocumentNumber: string | null;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transactionDate: string;
  postedAtUtc: string;
  postedAtIst: string;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
  actorEmployeeCode: string | null;
  supplierName: string | null;
  supplierCity: string | null;
  customerName: string | null;
  customerCity: string | null;
  partyName: string | null;
  partyCity: string | null;
  vehicleNumber: string | null;
  referenceNumber: string | null;
  notes: string | null;
  editedByOwner?: boolean;
  ownerRemark?: string | null;
  netQuantityKg: number;
  totalPrice: number | null;
  items: StockReportMovementItem[];
}

export interface StockReportBalanceRow {
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  commodityId: string;
  commodityName: string;
  openingStockKg: number;
  periodInwardKg: number;
  periodOutwardKg: number;
  netChangeKg: number;
  closingStockKg: number;
  lastActorName: string | null;
  lastActorRole: 'EMPLOYEE' | 'OWNER_ADMIN' | null;
  lastActorEmployeeCode: string | null;
  lastDocumentNumber: string | null;
  lastMovedAtIst: string | null;
}

export interface StockReportActorSummary {
  actorUserId: string;
  actorName: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  employeeCode: string | null;
  approvedMovementCount: number;
  directEntryCount: number;
  reversalCount: number;
  totalTransactions: number;
  totalInwardKg: number;
  totalOutwardKg: number;
  netChangeKg: number;
}

export interface StockReportSummary {
  approvedMovementCount: number;
  directEntryCount: number;
  reversalCount: number;
  totalTransactionCount: number;
  totalInwardKg: number;
  totalOutwardKg: number;
  netChangeKg: number;
  openingTotalStockKg: number;
  closingTotalStockKg: number;
  activeWarehouseCount: number;
  commodityBalanceCount: number;
}

export interface StockReportListItem {
  id: string;
  slug: string;
  businessId: string;
  businessName: string;
  reportType: ReportFrequency;
  periodKey: string;
  periodLabel: string;
  periodStartDate: string;
  periodEndDate: string;
  scheduledForUtc: string;
  scheduledForIst: string;
  generatedAtUtc: string;
  generatedAtIst: string;
  triggerSource: ReportTriggerSource;
  isLiveSnapshot: boolean;
  summary: StockReportSummary;
}

export interface StockReportDetail extends StockReportListItem {
  schemaVersion?: number;
  movements: StockReportMovement[];
  warehouseBalances: StockReportBalanceRow[];
  actorSummaries: StockReportActorSummary[];
}

interface TxRow {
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

interface LedgerRow {
  id: string;
  transaction_id: string;
  warehouse_id: string;
  commodity_id: string;
  entry_type: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: 1 | -1;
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
}

interface SubmissionLinkRow {
  id: string;
  approved_transaction_id: string | null;
  submitted_by: string;
  submitted_at: string;
  edited_by_owner?: boolean | null;
  owner_remark?: string | null;
}

interface BusinessLedgerContext {
  businessId: string;
  businessName: string;
  businessCreatedAt: Date;
  warehouses: Map<string, { id: string; name: string; code: string; status: string }>;
  commodities: Map<string, { id: string; name: string; isActive: boolean }>;
  assignedPairs: Array<{ warehouseId: string; commodityId: string }>;
  transactions: TxRow[];
  entriesByTx: Map<string, LedgerRow[]>;
  approvedSubmissionsByTx: Map<string, SubmissionLinkRow>;
  supersededTxIds: Set<string>;
  actorsById: Map<string, { role: 'EMPLOYEE' | 'OWNER_ADMIN'; name: string; employeeCode: string | null }>;
}

const CURRENT_REPORT_SCHEMA_VERSION = 3;

export interface CallerIdentity {
  userId: string;
  fullName?: string;
}

interface StoredReportRow {
  id: string;
  business_id: string;
  report_type: ReportFrequency;
  period_key: string;
  period_label: string;
  period_start_date: string;
  period_end_date: string;
  period_start_utc: string;
  period_end_utc: string;
  scheduled_for_ist: string;
  generated_at: string;
  trigger_source: ReportTriggerSource;
  summary_json: StockReportSummary;
  payload_json: {
    schemaVersion?: number;
    businessName: string;
    isLiveSnapshot?: boolean;
    movements: StockReportMovement[];
    warehouseBalances: StockReportBalanceRow[];
    actorSummaries?: StockReportActorSummary[];
  };
}

let stockReportsTableAvailable: boolean | null = null;
const memoryReportCache = new Map<string, StockReportDetail>();

function memoryCacheKey(businessId: string, reportType: ReportFrequency, periodKey: string): string {
  return `${businessId}::${reportType}::${periodKey}`;
}

function isMissingRelationError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  return /stock_reports/i.test(error.message || '') && /does not exist|not find/i.test(error.message || '');
}

function roundKg(value: number): number {
  return roundWeightKg(value);
}

function computeLineTotalPrice(
  enteredQuantity: number,
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG',
  quantityKg: number,
  pricePerUnit: number | null,
  priceUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null
): number | null {
  if (pricePerUnit === null || !Number.isFinite(pricePerUnit) || pricePerUnit <= 0 || !priceUnit) {
    return null;
  }
  let qtyInPriceUnit: number | null = null;
  if (priceUnit === 'KG') qtyInPriceUnit = quantityKg;
  else if (priceUnit === 'QUINTAL') qtyInPriceUnit = quantityKg / 100;
  else if (priceUnit === 'METRIC_TONNE') qtyInPriceUnit = quantityKg / 1000;
  else if (priceUnit === 'BAG') qtyInPriceUnit = enteredUnit === 'BAG' ? enteredQuantity : null;

  if (qtyInPriceUnit === null || !Number.isFinite(qtyInPriceUnit)) return null;
  return Math.round(qtyInPriceUnit * pricePerUnit * 100) / 100;
}

async function fetchAllAdminRows<T>(
  fetchBatch: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { code?: string; message?: string } | null }>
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

async function resolveActorsMap(
  businessId: string,
  extraUserIds: string[],
  dbClient: SupabaseClient = supabaseAdmin,
  callerIdentity?: CallerIdentity
): Promise<Map<string, { role: 'EMPLOYEE' | 'OWNER_ADMIN'; name: string; employeeCode: string | null }>> {
  const map = new Map<string, { role: 'EMPLOYEE' | 'OWNER_ADMIN'; name: string; employeeCode: string | null }>();

  const [{ data: memberships }, { data: invitations }] = await Promise.all([
    dbClient
      .from('business_memberships')
      .select('user_id, role, employee_code, status')
      .eq('business_id', businessId),
    dbClient
      .from('business_invitations')
      .select('accepted_by, full_name')
      .eq('business_id', businessId)
      .eq('status', 'ACCEPTED'),
  ]);

  const membershipByUser = new Map<
    string,
    { role: 'EMPLOYEE' | 'OWNER_ADMIN'; employeeCode: string | null; status: string }
  >();
  for (const m of (memberships || []) as Array<{
    user_id: string;
    role: string;
    employee_code: string | null;
    status: string;
  }>) {
    if (!m.user_id) continue;
    const upper = (m.role || '').toUpperCase();
    const mappedRole: 'EMPLOYEE' | 'OWNER_ADMIN' = upper === 'EMPLOYEE' ? 'EMPLOYEE' : 'OWNER_ADMIN';
    const existing = membershipByUser.get(m.user_id);
    if (!existing || m.status === 'ACTIVE') {
      membershipByUser.set(m.user_id, {
        role: mappedRole,
        employeeCode: m.employee_code || null,
        status: m.status,
      });
    }
  }

  const inviteNameByUser = new Map<string, string>();
  for (const inv of (invitations || []) as Array<{ accepted_by: string | null; full_name: string | null }>) {
    if (inv.accepted_by && inv.full_name?.trim()) {
      inviteNameByUser.set(inv.accepted_by, inv.full_name.trim());
    }
  }

  const allUserIds = Array.from(new Set([...membershipByUser.keys(), ...extraUserIds].filter(Boolean)));
  const profileNameByUser = new Map<string, string>();

  for (let i = 0; i < allUserIds.length; i += 200) {
    const chunk = allUserIds.slice(i, i + 200);
    const { data: profiles } = await dbClient
      .from('user_profiles')
      .select('id, full_name')
      .in('id', chunk);
    for (const p of (profiles || []) as Array<{ id: string; full_name: string | null }>) {
      if (p.id && p.full_name?.trim()) {
        profileNameByUser.set(p.id, p.full_name.trim());
      }
    }
  }

  const missingNameIds = allUserIds.filter(
    (uid) =>
      !profileNameByUser.has(uid) &&
      !inviteNameByUser.has(uid) &&
      !(callerIdentity && callerIdentity.userId === uid && callerIdentity.fullName?.trim())
  );

  const adminNameByUser = new Map<string, string>();
  if (missingNameIds.length > 0) {
    const results = await Promise.allSettled(
      missingNameIds.map((uid) => supabaseAdmin.auth.admin.getUserById(uid))
    );
    results.forEach((result, index) => {
      if (result.status !== 'fulfilled') return;
      const user = result.value.data.user;
      if (!user) return;
      const fullName =
        (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
        (typeof user.user_metadata?.name === 'string' && user.user_metadata.name.trim()) ||
        user.email ||
        '';
      if (fullName) {
        adminNameByUser.set(missingNameIds[index], fullName);
      }
    });
  }

  for (const uid of allUserIds) {
    const mem = membershipByUser.get(uid);
    const role = mem?.role || 'EMPLOYEE';
    const callerName =
      callerIdentity && callerIdentity.userId === uid ? callerIdentity.fullName?.trim() : undefined;
    const resolvedName =
      profileNameByUser.get(uid) ||
      inviteNameByUser.get(uid) ||
      callerName ||
      adminNameByUser.get(uid) ||
      mem?.employeeCode ||
      (role === 'OWNER_ADMIN' ? 'Owner' : 'Employee');
    map.set(uid, { role, name: resolvedName, employeeCode: mem?.employeeCode || null });
  }

  return map;
}

export async function loadBusinessLedgerContext(
  businessId: string,
  dbClient: SupabaseClient = supabaseAdmin,
  callerIdentity?: CallerIdentity
): Promise<BusinessLedgerContext> {
  const [businessRes, warehousesRes, commoditiesRes, assignmentsRes, transactions, ledgerEntries, submissions, editRevisionsRes] =
    await Promise.all([
      dbClient
        .from('businesses')
        .select('id, name, created_at')
        .eq('id', businessId)
        .single(),
      dbClient
        .from('warehouses')
        .select('id, name, warehouse_code, status')
        .eq('business_id', businessId),
      dbClient
        .from('business_commodities')
        .select('id, name, is_active')
        .eq('business_id', businessId),
      dbClient
        .from('warehouse_commodities')
        .select('warehouse_id, commodity_id')
        .eq('business_id', businessId),
      fetchAllAdminRows<TxRow>((from, to) =>
        dbClient
          .from('stock_transactions')
          .select(
            'id, warehouse_id, document_number, transaction_type, status, transaction_date, reference_number, notes, vehicle_number, sender_name, sender_city, receiver_name, receiver_city, reverses_transaction_id, created_by, created_at'
          )
          .eq('business_id', businessId)
          .order('created_at', { ascending: true })
          .range(from, to)
      ),
      fetchAllAdminRows<LedgerRow>((from, to) =>
        dbClient
          .from('stock_ledger_entries')
          .select(
            'id, transaction_id, warehouse_id, commodity_id, entry_type, direction, entered_quantity, entered_unit, bag_weight_kg, estimated_weight_kg, actual_weight, actual_weight_unit, actual_weight_kg, effective_weight_kg, price_per_unit, price_unit, quantity_kg, signed_quantity_kg'
          )
          .eq('business_id', businessId)
          .order('created_at', { ascending: true })
          .range(from, to)
      ),
      fetchAllAdminRows<SubmissionLinkRow>((from, to) =>
        dbClient
          .from('stock_transaction_submissions')
          .select('id, approved_transaction_id, submitted_by, submitted_at, edited_by_owner, owner_remark')
          .eq('business_id', businessId)
          .not('approved_transaction_id', 'is', null)
          .range(from, to)
      ),
      dbClient
        .from('stock_submission_edit_revisions')
        .select('superseded_transaction_id, reversal_transaction_id')
        .eq('business_id', businessId),
    ]);

  if (businessRes.error || !businessRes.data) {
    throw new Error(businessRes.error?.message || 'Business not found.');
  }

  const warehouses = new Map<string, { id: string; name: string; code: string; status: string }>();
  for (const wh of (warehousesRes.data || []) as Array<{
    id: string;
    name: string;
    warehouse_code: string;
    status: string;
  }>) {
    warehouses.set(wh.id, {
      id: wh.id,
      name: wh.name,
      code: wh.warehouse_code,
      status: wh.status,
    });
  }

  const commodities = new Map<string, { id: string; name: string; isActive: boolean }>();
  for (const comm of (commoditiesRes.data || []) as Array<{
    id: string;
    name: string;
    is_active: boolean;
  }>) {
    commodities.set(comm.id, {
      id: comm.id,
      name: comm.name,
      isActive: comm.is_active,
    });
  }

  const entriesByTx = new Map<string, LedgerRow[]>();
  for (const entry of ledgerEntries) {
    const list = entriesByTx.get(entry.transaction_id) || [];
    list.push(entry);
    entriesByTx.set(entry.transaction_id, list);
  }

  const approvedSubmissionsByTx = new Map<string, SubmissionLinkRow>();
  for (const sub of submissions) {
    if (sub.approved_transaction_id) {
      approvedSubmissionsByTx.set(sub.approved_transaction_id, sub);
    }
  }

  const supersededTxIds = new Set<string>();
  if (!editRevisionsRes.error && editRevisionsRes.data) {
    for (const rev of editRevisionsRes.data as Array<{
      superseded_transaction_id: string;
      reversal_transaction_id: string;
    }>) {
      if (rev.superseded_transaction_id) supersededTxIds.add(rev.superseded_transaction_id);
      if (rev.reversal_transaction_id) supersededTxIds.add(rev.reversal_transaction_id);
    }
  }

  const actorIds = Array.from(
    new Set([
      ...transactions.map((t) => t.created_by),
      ...submissions.map((s) => s.submitted_by),
    ])
  );
  const actorsById = await resolveActorsMap(businessId, actorIds, dbClient, callerIdentity);

  return {
    businessId,
    businessName: businessRes.data.name,
    businessCreatedAt: new Date(businessRes.data.created_at),
    warehouses,
    commodities,
    assignedPairs: ((assignmentsRes.data || []) as Array<{
      warehouse_id: string;
      commodity_id: string;
    }>).map((row) => ({
      warehouseId: row.warehouse_id,
      commodityId: row.commodity_id,
    })),
    transactions,
    entriesByTx,
    approvedSubmissionsByTx,
    supersededTxIds,
    actorsById,
  };
}

/**
 * Computes a complete, deterministic stock exchange + ending stock report snapshot
 * for the given period window from immutable ledger records.
 */
export function buildReportSnapshotFromContext(
  context: BusinessLedgerContext,
  window: ReportPeriodWindow,
  triggerSource: ReportTriggerSource,
  generatedAt: Date = new Date()
): StockReportDetail {
  const startMs = window.periodStartUtc.getTime();
  const endMs = window.periodEndUtc.getTime();

  const openingByPair = new Map<string, number>();
  const periodInwardByPair = new Map<string, number>();
  const periodOutwardByPair = new Map<string, number>();
  const lastActivityByPair = new Map<
    string,
    {
      actorName: string;
      actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
      employeeCode: string | null;
      documentNumber: string;
      postedAtIst: string;
      postedAtMs: number;
    }
  >();
  const actorTotals = new Map<string, StockReportActorSummary>();
  const pairIds = new Set<string>();

  for (const assigned of context.assignedPairs) {
    pairIds.add(`${assigned.warehouseId}::${assigned.commodityId}`);
  }

  let openingTotalStockKg = 0;
  let totalInwardKg = 0;
  let totalOutwardKg = 0;
  let approvedMovementCount = 0;
  let directEntryCount = 0;
  let reversalCount = 0;

  const movements: StockReportMovement[] = [];

  const txById = new Map<string, TxRow>();
  for (const tx of context.transactions) {
    txById.set(tx.id, tx);
  }

  for (const tx of context.transactions) {
    const txMs = new Date(tx.created_at).getTime();
    if (txMs >= endMs) continue;
    if (context.supersededTxIds.has(tx.id)) continue;

    const entries = context.entriesByTx.get(tx.id) || [];
    const approvedSub = context.approvedSubmissionsByTx.get(tx.id);
    const txSource: MovementSourceType =
      tx.transaction_type === 'REVERSAL'
        ? 'REVERSAL'
        : approvedSub
          ? 'APPROVED_MOVEMENT'
          : 'OWNER_DIRECT_ENTRY';
    const txActorUserId = approvedSub?.submitted_by || tx.created_by;
    const txActor = context.actorsById.get(txActorUserId);
    const txActorRole =
      txActor?.role || (txSource === 'APPROVED_MOVEMENT' ? 'EMPLOYEE' : 'OWNER_ADMIN');
    const txActorName =
      txActor?.name || (txActorRole === 'EMPLOYEE' ? 'Employee' : 'Owner');
    const txActorCode = txActor?.employeeCode || null;

    for (const entry of entries) {
      const pairKey = `${entry.warehouse_id}::${entry.commodity_id}`;
      const existingLast = lastActivityByPair.get(pairKey);
      if (!existingLast || txMs >= existingLast.postedAtMs) {
        lastActivityByPair.set(pairKey, {
          actorName: txActorName,
          actorRole: txActorRole,
          employeeCode: txActorCode,
          documentNumber: tx.document_number,
          postedAtIst: formatIstTimestamp(tx.created_at),
          postedAtMs: txMs,
        });
      }
    }

    if (txMs < startMs) {
      for (const entry of entries) {
        const pairKey = `${entry.warehouse_id}::${entry.commodity_id}`;
        pairIds.add(pairKey);
        const signedKg = Number(entry.signed_quantity_kg);
        openingByPair.set(pairKey, roundKg((openingByPair.get(pairKey) || 0) + signedKg));
        openingTotalStockKg = roundKg(openingTotalStockKg + signedKg);
      }
      continue;
    }

    // Transaction falls within [startMs, endMs)
    const source = txSource;

    if (source === 'APPROVED_MOVEMENT') {
      approvedMovementCount += 1;
    } else if (source === 'OWNER_DIRECT_ENTRY') {
      directEntryCount += 1;
    } else {
      reversalCount += 1;
    }

    let netQuantityKg = 0;
    let txInwardKg = 0;
    let txOutwardKg = 0;
    const mappedItems: StockReportMovementItem[] = entries.map((entry) => {
      const pairKey = `${entry.warehouse_id}::${entry.commodity_id}`;
      pairIds.add(pairKey);
      const qtyKg = roundKg(Number(entry.quantity_kg));
      const signedKg = roundKg(Number(entry.signed_quantity_kg));
      netQuantityKg = roundKg(netQuantityKg + signedKg);

      if (signedKg > 0) {
        txInwardKg = roundKg(txInwardKg + signedKg);
        totalInwardKg = roundKg(totalInwardKg + signedKg);
        periodInwardByPair.set(pairKey, roundKg((periodInwardByPair.get(pairKey) || 0) + signedKg));
      } else if (signedKg < 0) {
        const outAbs = roundKg(-signedKg);
        txOutwardKg = roundKg(txOutwardKg + outAbs);
        totalOutwardKg = roundKg(totalOutwardKg + outAbs);
        periodOutwardByPair.set(pairKey, roundKg((periodOutwardByPair.get(pairKey) || 0) + outAbs));
      }

      const enteredQuantity = Number(entry.entered_quantity);
      const bagWeightKg = entry.bag_weight_kg === null ? null : Number(entry.bag_weight_kg);
      const weights = computeEffectiveWeightKg({
        enteredQuantity,
        enteredUnit: entry.entered_unit,
        bagWeightKg,
        actualWeight: entry.actual_weight === undefined || entry.actual_weight === null ? null : Number(entry.actual_weight),
        actualWeightUnit: normalizeActualWeightUnit(entry.actual_weight_unit),
        estimatedWeightKg: entry.estimated_weight_kg === undefined || entry.estimated_weight_kg === null ? null : Number(entry.estimated_weight_kg),
        actualWeightKg: entry.actual_weight_kg === undefined || entry.actual_weight_kg === null ? null : Number(entry.actual_weight_kg),
        effectiveWeightKg: entry.effective_weight_kg === undefined || entry.effective_weight_kg === null ? qtyKg : Number(entry.effective_weight_kg),
      });
      const pricePerUnit = entry.price_per_unit === null ? null : Number(entry.price_per_unit);
      return {
        id: entry.id,
        commodityId: entry.commodity_id,
        commodityName: context.commodities.get(entry.commodity_id)?.name || 'Commodity',
        entryType: entry.entry_type,
        direction: entry.direction,
        enteredQuantity,
        enteredUnit: entry.entered_unit,
        bagWeightKg,
        estimatedWeightKg: weights.estimatedWeightKg,
        actualWeight: weights.actualWeight,
        actualWeightUnit: weights.actualWeightUnit,
        actualWeightKg: weights.actualWeightKg,
        effectiveWeightKg: weights.effectiveWeightKg,
        quantityKg: weights.effectiveWeightKg,
        signedQuantityKg: signedKg,
        pricePerUnit,
        priceUnit: entry.price_unit,
        lineTotalPrice: computeLineTotalPrice(
          enteredQuantity,
          entry.entered_unit,
          weights.effectiveWeightKg,
          pricePerUnit,
          entry.price_unit
        ),
      };
    });

    const wh = context.warehouses.get(tx.warehouse_id);
    const actorUserId = txActorUserId;
    const actorSummary = actorTotals.get(actorUserId) || {
      actorUserId,
      actorName: txActorName,
      actorRole: txActorRole,
      employeeCode: txActorCode,
      approvedMovementCount: 0,
      directEntryCount: 0,
      reversalCount: 0,
      totalTransactions: 0,
      totalInwardKg: 0,
      totalOutwardKg: 0,
      netChangeKg: 0,
    };
    if (source === 'APPROVED_MOVEMENT') actorSummary.approvedMovementCount += 1;
    else if (source === 'OWNER_DIRECT_ENTRY') actorSummary.directEntryCount += 1;
    else actorSummary.reversalCount += 1;
    actorSummary.totalTransactions += 1;
    actorSummary.totalInwardKg = roundKg(actorSummary.totalInwardKg + txInwardKg);
    actorSummary.totalOutwardKg = roundKg(actorSummary.totalOutwardKg + txOutwardKg);
    actorSummary.netChangeKg = roundKg(actorSummary.totalInwardKg - actorSummary.totalOutwardKg);
    actorTotals.set(actorUserId, actorSummary);

    const originalTx = tx.reverses_transaction_id ? txById.get(tx.reverses_transaction_id) : undefined;
    const pricedTotals = mappedItems
      .map((item) => item.lineTotalPrice)
      .filter((val): val is number => val !== null);
    const totalPrice =
      mappedItems.length > 0 && pricedTotals.length === mappedItems.length
        ? Math.round(pricedTotals.reduce((acc, v) => acc + v, 0) * 100) / 100
        : null;

    const supplierName =
      tx.transaction_type === 'INWARD' ||
      (tx.transaction_type === 'REVERSAL' && originalTx?.transaction_type === 'INWARD')
        ? tx.sender_name || originalTx?.sender_name || null
        : null;
    const supplierCity = supplierName
      ? tx.sender_city || originalTx?.sender_city || null
      : null;
    const customerName =
      tx.transaction_type === 'OUTWARD' ||
      (tx.transaction_type === 'REVERSAL' && originalTx?.transaction_type === 'OUTWARD')
        ? tx.receiver_name || originalTx?.receiver_name || null
        : null;
    const customerCity = customerName
      ? tx.receiver_city || originalTx?.receiver_city || null
      : null;

    movements.push({
      transactionId: tx.id,
      documentNumber: tx.document_number,
      source,
      submissionId: approvedSub?.id || null,
      submittedAtUtc: approvedSub?.submitted_at || null,
      submittedAtIst: approvedSub?.submitted_at ? formatIstTimestamp(approvedSub.submitted_at) : null,
      reversalOfDocumentNumber: originalTx?.document_number || null,
      transactionType: tx.transaction_type,
      status: tx.status,
      transactionDate: tx.transaction_date,
      postedAtUtc: tx.created_at,
      postedAtIst: formatIstTimestamp(tx.created_at),
      warehouseId: tx.warehouse_id,
      warehouseName: wh?.name || 'Warehouse',
      warehouseCode: wh?.code || '',
      actorUserId,
      actorRole: txActorRole,
      actorName: txActorName,
      actorEmployeeCode: txActorCode,
      supplierName,
      supplierCity,
      customerName,
      customerCity,
      partyName: supplierName || customerName || tx.sender_name || tx.receiver_name || null,
      partyCity: supplierCity || customerCity || tx.sender_city || tx.receiver_city || null,
      vehicleNumber: tx.vehicle_number,
      referenceNumber: tx.reference_number,
      notes: tx.notes,
      editedByOwner: Boolean(approvedSub?.edited_by_owner),
      ownerRemark: approvedSub?.owner_remark || null,
      netQuantityKg,
      totalPrice,
      items: mappedItems,
    });
  }

  movements.sort((a, b) => new Date(b.postedAtUtc).getTime() - new Date(a.postedAtUtc).getTime());

  const actorSummaries = Array.from(actorTotals.values()).sort(
    (a, b) => b.totalTransactions - a.totalTransactions || a.actorName.localeCompare(b.actorName)
  );

  const warehouseBalances: StockReportBalanceRow[] = [];
  for (const pairKey of pairIds) {
    const [warehouseId, commodityId] = pairKey.split('::');
    const wh = context.warehouses.get(warehouseId);
    const comm = context.commodities.get(commodityId);
    const openingStockKg = roundKg(openingByPair.get(pairKey) || 0);
    const periodInwardKg = roundKg(periodInwardByPair.get(pairKey) || 0);
    const periodOutwardKg = roundKg(periodOutwardByPair.get(pairKey) || 0);
    const netChangeKg = roundKg(periodInwardKg - periodOutwardKg);
    const closingStockKg = roundKg(openingStockKg + netChangeKg);
    const lastActivity = lastActivityByPair.get(pairKey);

    warehouseBalances.push({
      warehouseId,
      warehouseName: wh?.name || 'Warehouse',
      warehouseCode: wh?.code || '',
      commodityId,
      commodityName: comm?.name || 'Commodity',
      openingStockKg,
      periodInwardKg,
      periodOutwardKg,
      netChangeKg,
      closingStockKg,
      lastActorName: lastActivity?.actorName || null,
      lastActorRole: lastActivity?.actorRole || null,
      lastActorEmployeeCode: lastActivity?.employeeCode || null,
      lastDocumentNumber: lastActivity?.documentNumber || null,
      lastMovedAtIst: lastActivity?.postedAtIst || null,
    });
  }

  warehouseBalances.sort(
    (a, b) =>
      a.warehouseName.localeCompare(b.warehouseName) ||
      b.closingStockKg - a.closingStockKg ||
      a.commodityName.localeCompare(b.commodityName)
  );

  const closingTotalStockKg = roundKg(openingTotalStockKg + totalInwardKg - totalOutwardKg);
  const netChangeKg = roundKg(totalInwardKg - totalOutwardKg);
  const activeWarehouseCount = Array.from(context.warehouses.values()).filter(
    (w) => (w.status || '').toUpperCase() === 'ACTIVE'
  ).length;

  const slug = buildReportSlug(window.reportType, window.periodKey);

  return {
    id: slug,
    slug,
    schemaVersion: CURRENT_REPORT_SCHEMA_VERSION,
    businessId: context.businessId,
    businessName: context.businessName,
    reportType: window.reportType,
    periodKey: window.periodKey,
    periodLabel: window.periodLabel,
    periodStartDate: window.periodStartDate,
    periodEndDate: window.periodEndDate,
    scheduledForUtc: window.scheduledForUtc.toISOString(),
    scheduledForIst: formatIstTimestamp(window.scheduledForUtc),
    generatedAtUtc: generatedAt.toISOString(),
    generatedAtIst: formatIstTimestamp(generatedAt),
    triggerSource,
    isLiveSnapshot: window.isLiveSnapshot,
    summary: {
      approvedMovementCount,
      directEntryCount,
      reversalCount,
      totalTransactionCount: movements.length,
      totalInwardKg,
      totalOutwardKg,
      netChangeKg,
      openingTotalStockKg,
      closingTotalStockKg,
      activeWarehouseCount,
      commodityBalanceCount: warehouseBalances.length,
    },
    movements,
    warehouseBalances,
    actorSummaries,
  };
}

function rowToReportDetail(row: StoredReportRow): StockReportDetail {
  const slug = buildReportSlug(row.report_type, row.period_key);
  return {
    id: row.id,
    slug,
    schemaVersion: row.payload_json?.schemaVersion ?? 1,
    businessId: row.business_id,
    businessName: row.payload_json?.businessName || 'DhaanyaOS Business',
    reportType: row.report_type,
    periodKey: row.period_key,
    periodLabel: row.period_label,
    periodStartDate: row.period_start_date,
    periodEndDate: row.period_end_date,
    scheduledForUtc: row.scheduled_for_ist,
    scheduledForIst: formatIstTimestamp(row.scheduled_for_ist),
    generatedAtUtc: row.generated_at,
    generatedAtIst: formatIstTimestamp(row.generated_at),
    triggerSource: row.trigger_source,
    isLiveSnapshot: Boolean(row.payload_json?.isLiveSnapshot),
    summary: row.summary_json,
    movements: row.payload_json?.movements || [],
    warehouseBalances: row.payload_json?.warehouseBalances || [],
    actorSummaries: row.payload_json?.actorSummaries || [],
  };
}

async function fetchStoredReports(
  businessId: string,
  reportType?: ReportFrequency
): Promise<StockReportDetail[]> {
  if (stockReportsTableAvailable === false) {
    return Array.from(memoryReportCache.values()).filter(
      (r) => r.businessId === businessId && (!reportType || r.reportType === reportType)
    );
  }

  let query = supabaseAdmin
    .from('stock_reports')
    .select('*')
    .eq('business_id', businessId)
    .order('period_end_date', { ascending: false })
    .order('generated_at', { ascending: false });

  if (reportType) {
    query = query.eq('report_type', reportType);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingRelationError(error)) {
      stockReportsTableAvailable = false;
      return Array.from(memoryReportCache.values()).filter(
        (r) => r.businessId === businessId && (!reportType || r.reportType === reportType)
      );
    }
    throw new Error(error.message || 'Failed to read stock reports.');
  }

  stockReportsTableAvailable = true;
  return ((data || []) as StoredReportRow[]).map(rowToReportDetail);
}

async function persistReports(reports: StockReportDetail[], windowBySlug: Map<string, ReportPeriodWindow>): Promise<void> {
  if (reports.length === 0 || getActiveSupportContext()) return;

  for (const report of reports) {
    memoryReportCache.set(
      memoryCacheKey(report.businessId, report.reportType, report.periodKey),
      report
    );
  }

  if (stockReportsTableAvailable === false) return;

  const rows = reports.map((report) => {
    const win = windowBySlug.get(report.slug);
    return {
      business_id: report.businessId,
      report_type: report.reportType,
      period_key: report.periodKey,
      period_label: report.periodLabel,
      period_start_date: report.periodStartDate,
      period_end_date: report.periodEndDate,
      period_start_utc: (win?.periodStartUtc || new Date(`${report.periodStartDate}T00:00:00.000Z`)).toISOString(),
      period_end_utc: (win?.periodEndUtc || new Date(report.scheduledForUtc)).toISOString(),
      scheduled_for_ist: report.scheduledForUtc,
      generated_at: report.generatedAtUtc,
      trigger_source: report.triggerSource,
      summary_json: report.summary,
      payload_json: {
        schemaVersion: CURRENT_REPORT_SCHEMA_VERSION,
        businessName: report.businessName,
        isLiveSnapshot: report.isLiveSnapshot,
        movements: report.movements,
        warehouseBalances: report.warehouseBalances,
        actorSummaries: report.actorSummaries,
      },
    };
  });

  const { error } = await supabaseAdmin.from('stock_reports').upsert(rows, {
    onConflict: 'business_id,report_type,period_key',
    ignoreDuplicates: false,
  });

  if (error) {
    if (isMissingRelationError(error)) {
      stockReportsTableAvailable = false;
      return;
    }
    console.warn('[Stock Reports] Failed to persist snapshots to stock_reports:', error.message);
  } else {
    stockReportsTableAvailable = true;
  }
}

/**
 * Ensures every completed scheduled report due up to `now` exists for `businessId`,
 * generating missing reports cleanly (scheduled cron run or catch-up backfill).
 */
export async function ensureScheduledReportsForBusiness(
  businessId: string,
  options: {
    reportType?: ReportFrequency;
    triggerSource?: ReportTriggerSource;
    now?: Date;
    dbClient?: SupabaseClient;
    callerIdentity?: CallerIdentity;
  } = {}
): Promise<StockReportDetail[]> {
  const dbClient = options.dbClient || supabaseAdmin;
  const now = options.now || new Date();
  const triggerSource = options.triggerSource || 'CATCHUP';
  const typesToCheck = options.reportType ? [options.reportType] : REPORT_FREQUENCIES;

  const existing = await fetchStoredReports(businessId, options.reportType);
  const existingByKey = new Map<string, StockReportDetail>();
  for (const r of existing) {
    if ((r.schemaVersion ?? 1) >= CURRENT_REPORT_SCHEMA_VERSION) {
      existingByKey.set(`${r.reportType}::${r.periodKey}`, r);
    }
  }

  // Load business metadata + full ledger once only if needed
  let ledgerContext: BusinessLedgerContext | null = null;
  const getLedgerContext = async () => {
    if (!ledgerContext) {
      ledgerContext = await loadBusinessLedgerContext(businessId, dbClient, options.callerIdentity);
    }
    return ledgerContext;
  };

  // Determine earliest start date from business creation (or earliest tx)
  const { data: businessRow } = await dbClient
    .from('businesses')
    .select('created_at')
    .eq('id', businessId)
    .maybeSingle();

  const businessStartDate = businessRow?.created_at
    ? new Date(businessRow.created_at)
    : now;

  const missingWindows: ReportPeriodWindow[] = [];
  const windowBySlug = new Map<string, ReportPeriodWindow>();

  for (const reportType of typesToCheck) {
    const dueWindows = enumerateDueScheduledPeriods(reportType, businessStartDate, now);
    for (const win of dueWindows) {
      const cacheKey = `${win.reportType}::${win.periodKey}`;
      if (!existingByKey.has(cacheKey)) {
        missingWindows.push(win);
        windowBySlug.set(buildReportSlug(win.reportType, win.periodKey), win);
      }
    }
  }

  if (missingWindows.length > 0) {
    const ctx = await getLedgerContext();
    const earliestTxDate =
      ctx.transactions.length > 0 ? new Date(ctx.transactions[0].created_at) : ctx.businessCreatedAt;
    const effectiveStart =
      earliestTxDate.getTime() < ctx.businessCreatedAt.getTime()
        ? earliestTxDate
        : ctx.businessCreatedAt;

    // Re-check if earliest transaction precedes business creation
    if (effectiveStart.getTime() < businessStartDate.getTime()) {
      for (const reportType of typesToCheck) {
        const expanded = enumerateDueScheduledPeriods(reportType, effectiveStart, now);
        for (const win of expanded) {
          const slug = buildReportSlug(win.reportType, win.periodKey);
          const cacheKey = `${win.reportType}::${win.periodKey}`;
          if (!existingByKey.has(cacheKey) && !windowBySlug.has(slug)) {
            missingWindows.push(win);
            windowBySlug.set(slug, win);
          }
        }
      }
    }

    const createdNow = missingWindows.map((win) => {
      const built = buildReportSnapshotFromContext(ctx, win, triggerSource, now);
      return built;
    });

    await persistReports(createdNow, windowBySlug);
    for (const built of createdNow) {
      existingByKey.set(`${built.reportType}::${built.periodKey}`, built);
    }
  }

  // Re-fetch from DB if DB table just succeeded so DB UUIDs are present; otherwise sort memory map
  const finalList = stockReportsTableAvailable
    ? await fetchStoredReports(businessId, options.reportType)
    : Array.from(existingByKey.values());

  return finalList.sort(
    (a, b) =>
      b.periodEndDate.localeCompare(a.periodEndDate) ||
      new Date(b.generatedAtUtc).getTime() - new Date(a.generatedAtUtc).getTime()
  );
}

/**
 * Generates an on-demand snapshot covering the live in-progress IST period up to `now`
 * (or runs catch-up generation for completed scheduled reports).
 */
export async function generateLiveReportForBusiness(
  businessId: string,
  reportType: ReportFrequency,
  now: Date = new Date(),
  dbClient: SupabaseClient = supabaseAdmin,
  callerIdentity?: CallerIdentity
): Promise<StockReportDetail> {
  const ctx = await loadBusinessLedgerContext(businessId, dbClient, callerIdentity);
  const window = buildLiveCurrentPeriodWindow(reportType, now);
  const report = buildReportSnapshotFromContext(ctx, window, 'MANUAL', now);
  const windowMap = new Map([[report.slug, window]]);
  await persistReports([report], windowMap);

  if (stockReportsTableAvailable) {
    const stored = await fetchStoredReports(businessId, reportType);
    const match = stored.find((item) => item.periodKey === report.periodKey);
    if (match) return match;
  }
  return report;
}

/**
 * Resolves a single StockReportDetail by UUID (when stored in DB) or composite slug (`DAILY--2026-12-16`).
 */
export async function resolveSingleStockReport(
  businessId: string,
  reportIdOrSlug: string,
  dbClient: SupabaseClient = supabaseAdmin,
  callerIdentity?: CallerIdentity
): Promise<StockReportDetail | null> {
  if (stockReportsTableAvailable !== false && /^[0-9a-f-]{36}$/i.test(reportIdOrSlug)) {
    const { data, error } = await supabaseAdmin
      .from('stock_reports')
      .select('*')
      .eq('business_id', businessId)
      .eq('id', reportIdOrSlug)
      .maybeSingle();

    if (!error && data) {
      const mapped = rowToReportDetail(data as StoredReportRow);
      if ((mapped.schemaVersion ?? 1) >= CURRENT_REPORT_SCHEMA_VERSION) {
        return mapped;
      }
      const slugFallback = mapped.slug;
      return resolveSingleStockReport(businessId, slugFallback, dbClient, callerIdentity);
    }
    if (error && isMissingRelationError(error)) {
      stockReportsTableAvailable = false;
    }
  }

  const parsedSlug = parseReportSlug(reportIdOrSlug);
  if (!parsedSlug) return null;

  const { reportType, periodKey } = parsedSlug;
  const cached = memoryReportCache.get(memoryCacheKey(businessId, reportType, periodKey));
  if (cached && (cached.schemaVersion ?? 1) >= CURRENT_REPORT_SCHEMA_VERSION) {
    return cached;
  }

  // Check DB by periodKey if available
  if (stockReportsTableAvailable !== false) {
    const { data, error } = await supabaseAdmin
      .from('stock_reports')
      .select('*')
      .eq('business_id', businessId)
      .eq('report_type', reportType)
      .eq('period_key', periodKey)
      .maybeSingle();
    if (!error && data) {
      const mapped = rowToReportDetail(data as StoredReportRow);
      if ((mapped.schemaVersion ?? 1) >= CURRENT_REPORT_SCHEMA_VERSION) {
        return mapped;
      }
    }
    if (error && isMissingRelationError(error)) {
      stockReportsTableAvailable = false;
    }
  }

  const now = new Date();
  const isLive = periodKey.endsWith('-LIVE');
  if (isLive) {
    const liveWin = buildLiveCurrentPeriodWindow(reportType, now);
    if (liveWin.periodKey === periodKey) {
      const ctx = await loadBusinessLedgerContext(businessId, dbClient, callerIdentity);
      const report = buildReportSnapshotFromContext(ctx, liveWin, 'MANUAL', now);
      memoryReportCache.set(memoryCacheKey(businessId, reportType, periodKey), report);
      return report;
    }
    return null;
  }

  // Ensure scheduled completed reports are populated and match periodKey
  const list = await ensureScheduledReportsForBusiness(businessId, {
    reportType,
    now,
    dbClient,
    callerIdentity,
  });
  return list.find((r) => r.periodKey === periodKey) || null;
}

/**
 * Runs scheduled or catch-up generation across all active businesses on the platform.
 */
export async function runReportsForAllBusinesses(options: {
  reportType?: ReportFrequency;
  triggerSource?: ReportTriggerSource;
  now?: Date;
} = {}): Promise<{ businessCount: number; generatedCount: number }> {
  const { data: businesses, error } = await supabaseAdmin
    .from('businesses')
    .select('id, created_at');

  if (error || !businesses) {
    console.warn('[Stock Reports] Could not list businesses for scheduler:', error?.message);
    return { businessCount: 0, generatedCount: 0 };
  }

  let generatedCount = 0;
  const triggerType =
    options.triggerSource === 'CATCHUP'
      ? 'STARTUP_CATCHUP'
      : options.triggerSource === 'MANUAL'
        ? 'MANUAL_ADMIN_RERUN'
        : 'SCHEDULED';
  const runFrequency = options.reportType || 'DAILY';

  for (const biz of businesses as Array<{ id: string; created_at: string }>) {
    const startedAt = Date.now();
    try {
      const before = memoryReportCache.size;
      await ensureScheduledReportsForBusiness(biz.id, options);
      if (memoryReportCache.size > before) {
        generatedCount += memoryReportCache.size - before;
      }

      if (options.triggerSource === 'SCHEDULED') {
        void supabaseAdmin
          .from('stock_report_scheduler_runs')
          .insert({
            frequency: runFrequency,
            trigger_type: triggerType,
            business_id: biz.id,
            status: 'SUCCESS',
            duration_ms: Date.now() - startedAt,
          })
          .then(({ error: logErr }) => {
            if (logErr) {
              console.warn('[Stock Reports] Run telemetry skipped:', logErr.message);
            }
          });
      }
    } catch (bizErr) {
      console.error(`[Stock Reports] Generation failed for business ${biz.id}:`, bizErr);
      void supabaseAdmin
        .from('stock_report_scheduler_runs')
        .insert({
          frequency: runFrequency,
          trigger_type: triggerType,
          business_id: biz.id,
          status: 'FAILED',
          error_summary: scrubPii(bizErr instanceof Error ? bizErr.message : String(bizErr), 800),
          duration_ms: Date.now() - startedAt,
        })
        .then(({ error: logErr }) => {
          if (logErr) {
            console.warn('[Stock Reports] Run failure telemetry skipped:', logErr.message);
          }
        });
    }
  }

  return {
    businessCount: businesses.length,
    generatedCount,
  };
}

export function getCurrentIstDateKey(): string {
  return toIstParts(new Date()).dateKey;
}
