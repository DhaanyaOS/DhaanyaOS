import type { SupabaseClient } from '@supabase/supabase-js';
import { SupportInspectionStore } from './support-context.js';

interface RpcResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

/**
 * Read-only service-role shims strictly scoped to `ctx.businessId` for the few PostgreSQL RPCs
 * that inspect `auth.uid()` inside PL/pgSQL when called on tenant GET endpoints.
 */
export async function runSupportReadOnlyRpc(
  supabaseAdmin: SupabaseClient,
  ctx: SupportInspectionStore,
  fnName: string,
  args: Record<string, unknown> = {}
): Promise<RpcResult> {
  if (fnName === 'get_business_warehouse_assignments') {
    const { data, error } = await supabaseAdmin
      .from('warehouse_assignments')
      .select('warehouse_id, user_id, status')
      .eq('business_id', ctx.businessId);

    if (error) {
      return { data: null, error: { message: error.message, code: error.code } };
    }

    const activeRows = (data || [])
      .filter((r) => String(r.status || '').toUpperCase() === 'ACTIVE')
      .map((r) => ({ warehouse_id: r.warehouse_id, user_id: r.user_id }));

    return { data: activeRows, error: null };
  }

  if (fnName === 'get_warehouse_stock_history_actors') {
    const businessId = String(args.p_business_id || '');
    const warehouseId = String(args.p_warehouse_id || '');
    if (businessId !== ctx.businessId || !warehouseId) {
      return { data: null, error: { message: 'Business scope mismatch.', code: '42501' } };
    }

    const { data: wh } = await supabaseAdmin
      .from('warehouses')
      .select('id')
      .eq('id', warehouseId)
      .eq('business_id', ctx.businessId)
      .maybeSingle();

    if (!wh) {
      return { data: null, error: { message: 'Warehouse not found in active business.', code: 'P0002' } };
    }

    const [txRes, subRes] = await Promise.all([
      supabaseAdmin
        .from('stock_transactions')
        .select('id, created_by, status')
        .eq('business_id', ctx.businessId)
        .eq('warehouse_id', warehouseId)
        .in('status', ['POSTED', 'REVERSED']),
      supabaseAdmin
        .from('stock_transaction_submissions')
        .select('approved_transaction_id, submitted_by')
        .eq('business_id', ctx.businessId)
        .eq('status', 'APPROVED')
        .not('approved_transaction_id', 'is', null),
    ]);

    if (txRes.error) {
      return { data: null, error: { message: txRes.error.message, code: txRes.error.code } };
    }

    const subByTxId = new Map<string, string>();
    for (const sub of (subRes.data || []) as Array<{ approved_transaction_id: string | null; submitted_by: string }>) {
      if (sub.approved_transaction_id) {
        subByTxId.set(sub.approved_transaction_id, sub.submitted_by);
      }
    }

    const seen = new Set<string>();
    const actors: Array<{ actor_user_id: string; actor_role: string }> = [];
    for (const tx of (txRes.data || []) as Array<{ id: string; created_by: string }>) {
      const submittedBy = subByTxId.get(tx.id);
      const actorUserId = submittedBy || tx.created_by;
      const actorRole = submittedBy ? 'EMPLOYEE' : 'OWNER_ADMIN';
      const key = `${actorRole}::${actorUserId}`;
      if (!seen.has(key)) {
        seen.add(key);
        actors.push({ actor_user_id: actorUserId, actor_role: actorRole });
      }
    }

    actors.sort((a, b) =>
      a.actor_role !== b.actor_role
        ? a.actor_role.localeCompare(b.actor_role)
        : a.actor_user_id.localeCompare(b.actor_user_id)
    );

    return { data: actors, error: null };
  }

  if (fnName === 'get_warehouse_stock_history') {
    return runWarehouseHistoryShim(supabaseAdmin, ctx, args);
  }

  return {
    data: null,
    error: {
      message: `Read-only support mode: RPC "${fnName}" is not permitted.`,
      code: 'SUPPORT_INSPECTION_READ_ONLY',
    },
  };
}

async function runWarehouseHistoryShim(
  supabaseAdmin: SupabaseClient,
  ctx: SupportInspectionStore,
  args: Record<string, unknown>
): Promise<RpcResult> {
  const businessId = String(args.p_business_id || '');
  const warehouseId = String(args.p_warehouse_id || '');
  if (businessId !== ctx.businessId || !warehouseId) {
    return { data: null, error: { message: 'Business scope mismatch.', code: '42501' } };
  }

  const { data: wh } = await supabaseAdmin
    .from('warehouses')
    .select('id')
    .eq('id', warehouseId)
    .eq('business_id', ctx.businessId)
    .maybeSingle();

  if (!wh) {
    return { data: null, error: { message: 'Warehouse not found in active business.', code: 'P0002' } };
  }

  const commodityId = args.p_commodity_id ? String(args.p_commodity_id) : null;
  const employeeId = args.p_employee_id ? String(args.p_employee_id) : null;
  const fromDate = args.p_from_date ? String(args.p_from_date) : null;
  const toDate = args.p_to_date ? String(args.p_to_date) : null;
  const supplierFilter = args.p_supplier ? String(args.p_supplier).trim().toLowerCase() : null;
  const customerFilter = args.p_customer ? String(args.p_customer).trim().toLowerCase() : null;
  const directionFilter = args.p_direction ? String(args.p_direction).trim().toUpperCase() : null;
  const limit = Math.min(100, Math.max(1, Number(args.p_limit || 10)));
  const offset = Math.max(0, Number(args.p_offset || 0));
  const createdBefore = args.p_created_before ? String(args.p_created_before) : null;

  let txQuery = supabaseAdmin
    .from('stock_transactions')
    .select(
      'id, document_number, transaction_type, status, transaction_date, reference_number, vehicle_number, sender_name, receiver_name, reverses_transaction_id, created_at, created_by'
    )
    .eq('business_id', ctx.businessId)
    .eq('warehouse_id', warehouseId)
    .in('status', ['POSTED', 'REVERSED'])
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });

  if (fromDate) txQuery = txQuery.gte('transaction_date', fromDate);
  if (toDate) txQuery = txQuery.lte('transaction_date', toDate);
  if (createdBefore) txQuery = txQuery.lte('created_at', createdBefore);

  const [txRes, revRes, subRes, commRes] = await Promise.all([
    txQuery,
    supabaseAdmin
      .from('stock_submission_edit_revisions')
      .select('superseded_transaction_id, reversal_transaction_id')
      .eq('business_id', ctx.businessId),
    supabaseAdmin
      .from('stock_transaction_submissions')
      .select('approved_transaction_id, submitted_by')
      .eq('business_id', ctx.businessId)
      .eq('status', 'APPROVED')
      .not('approved_transaction_id', 'is', null),
    supabaseAdmin
      .from('business_commodities')
      .select('id, name')
      .eq('business_id', ctx.businessId),
  ]);

  if (txRes.error) {
    return { data: null, error: { message: txRes.error.message, code: txRes.error.code } };
  }

  const supersededIds = new Set<string>();
  for (const r of (revRes.data || []) as Array<{
    superseded_transaction_id: string | null;
    reversal_transaction_id: string | null;
  }>) {
    if (r.superseded_transaction_id) supersededIds.add(r.superseded_transaction_id);
    if (r.reversal_transaction_id) supersededIds.add(r.reversal_transaction_id);
  }

  const subByTxId = new Map<string, string>();
  for (const sub of (subRes.data || []) as Array<{
    approved_transaction_id: string | null;
    submitted_by: string;
  }>) {
    if (sub.approved_transaction_id) subByTxId.set(sub.approved_transaction_id, sub.submitted_by);
  }

  const commNameMap = new Map<string, string>();
  for (const c of (commRes.data || []) as Array<{ id: string; name: string }>) {
    commNameMap.set(c.id, c.name);
  }

  const allTxs = (txRes.data || []) as Array<{
    id: string;
    document_number: string | null;
    transaction_type: string;
    status: string;
    transaction_date: string;
    reference_number: string | null;
    vehicle_number: string | null;
    sender_name: string | null;
    receiver_name: string | null;
    reverses_transaction_id: string | null;
    created_at: string;
    created_by: string;
  }>;

  const txById = new Map(allTxs.map((t) => [t.id, t]));
  const nonSuperseded = allTxs.filter((t) => !supersededIds.has(t.id));

  // Fetch ledger entries for candidate transactions
  const candidateIds = nonSuperseded.map((t) => t.id);
  const entriesByTx = new Map<string, Array<Record<string, unknown>>>();
  if (candidateIds.length > 0) {
    const { data: entryRows } = await supabaseAdmin
      .from('stock_ledger_entries')
      .select(
        'id, transaction_id, commodity_id, entry_type, direction, entered_quantity, entered_unit, bag_weight_kg, estimated_weight_kg, actual_weight, actual_weight_unit, actual_weight_kg, effective_weight_kg, quantity_kg, created_at'
      )
      .eq('business_id', ctx.businessId)
      .eq('warehouse_id', warehouseId)
      .in('transaction_id', candidateIds)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });

    for (const entry of (entryRows || []) as Array<Record<string, unknown>>) {
      const txId = String(entry.transaction_id);
      const list = entriesByTx.get(txId) || [];
      list.push(entry);
      entriesByTx.set(txId, list);
    }
  }

  const filtered = nonSuperseded
    .map((tx) => {
      const submittedBy = subByTxId.get(tx.id);
      const actorUserId = submittedBy || tx.created_by;
      const actorRole = submittedBy ? 'EMPLOYEE' : 'OWNER_ADMIN';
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
      return {
        tx,
        actorUserId,
        actorRole,
        supplierName,
        customerName,
        reversalOfDocumentNumber: original?.document_number ?? null,
        entries: entriesByTx.get(tx.id) || [],
      };
    })
    .filter((item) => {
      if (employeeId && item.actorUserId !== employeeId) return false;
      if (supplierFilter && !(item.supplierName || '').toLowerCase().includes(supplierFilter)) return false;
      if (customerFilter && !(item.customerName || '').toLowerCase().includes(customerFilter)) return false;
      if (commodityId || directionFilter) {
        const matchesLine = item.entries.some((e) => {
          if (commodityId && String(e.commodity_id) !== commodityId) return false;
          if (!directionFilter) return true;
          const entryType = String(e.entry_type);
          const dir = Number(e.direction);
          if (directionFilter === 'INWARD') {
            return entryType === 'OPENING' || (entryType !== 'OPENING' && dir === 1);
          }
          return entryType !== 'OPENING' && dir === -1;
        });
        if (!matchesLine) return false;
      }
      return true;
    });

  const paged = filtered.slice(offset, offset + limit).map((item) => ({
    id: item.tx.id,
    documentNumber: item.tx.document_number,
    transactionType: item.tx.transaction_type,
    status: item.tx.status,
    transactionDate: item.tx.transaction_date,
    referenceNumber: item.tx.reference_number,
    vehicleNumber: item.tx.vehicle_number,
    supplierName: item.supplierName,
    customerName: item.customerName,
    createdAt: item.tx.created_at,
    actorUserId: item.actorUserId,
    actorRole: item.actorRole,
    reversalOfDocumentNumber: item.reversalOfDocumentNumber,
    entries: item.entries.map((entry) => ({
      id: entry.id,
      commodityId: entry.commodity_id,
      commodityName: commNameMap.get(String(entry.commodity_id)) || 'Commodity',
      entryType: entry.entry_type,
      direction: entry.direction,
      enteredQuantity: entry.entered_quantity,
      enteredUnit: entry.entered_unit,
      bagWeightKg: entry.bag_weight_kg,
      estimatedWeightKg: entry.estimated_weight_kg,
      actualWeight: entry.actual_weight,
      actualWeightUnit: entry.actual_weight_unit,
      actualWeightKg: entry.actual_weight_kg,
      effectiveWeightKg: entry.effective_weight_kg,
      quantityKg: entry.quantity_kg,
    })),
  }));

  return {
    data: {
      total: filtered.length,
      transactions: paged,
    },
    error: null,
  };
}
