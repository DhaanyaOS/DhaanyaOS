import type {
  StockTransactionReview,
  StockTransactionSubmission,
  StockTransactionSubmissionItem,
} from '../../lib/api';

const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getIstDateKey(input: string | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) return '';
  return IST_DATE_FORMATTER.format(date);
}

export interface OwnerEditEligibility {
  editable: boolean;
  reason: 'PENDING' | 'BEFORE_CUTOFF' | 'AFTER_CUTOFF' | 'UNSUPPORTED_STATUS';
}

/**
 * Rule:
 * - PENDING_APPROVAL submissions remain editable by the owner until verified/rejected.
 * - APPROVED (verified) submissions remain editable by the owner only until 12:00 AM IST
 *   of the verification day (before the daily stock report runs).
 */
export function getOwnerEditEligibility(
  status: string | null | undefined,
  verifiedAt: string | null | undefined,
  fallbackCreatedAt?: string | null,
  now: Date = new Date()
): OwnerEditEligibility {
  if (status === 'PENDING_APPROVAL') {
    return { editable: true, reason: 'PENDING' };
  }
  if (status === 'APPROVED') {
    const anchor = verifiedAt || fallbackCreatedAt || null;
    if (!anchor) {
      return { editable: false, reason: 'AFTER_CUTOFF' };
    }
    const verifiedDay = getIstDateKey(anchor);
    const currentDay = getIstDateKey(now);
    if (verifiedDay && currentDay && verifiedDay === currentDay) {
      return { editable: true, reason: 'BEFORE_CUTOFF' };
    }
    return { editable: false, reason: 'AFTER_CUTOFF' };
  }
  return { editable: false, reason: 'UNSUPPORTED_STATUS' };
}

export interface SnapshotSubmission {
  warehouse_id?: string | null;
  transaction_type?: 'INWARD' | 'OUTWARD' | null;
  transaction_date?: string | null;
  reference_number?: string | null;
  vehicle_number?: string | null;
  sender_name?: string | null;
  sender_city?: string | null;
  receiver_name?: string | null;
  receiver_city?: string | null;
  notes?: string | null;
  owner_remark?: string | null;
}

export interface SnapshotItem {
  id?: string;
  commodity_id: string;
  line_order?: number;
  entered_quantity: number | string;
  entered_unit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bag_weight_kg?: number | string | null;
  estimated_weight_kg?: number | string | null;
  actual_weight?: number | string | null;
  actual_weight_unit?: string | null;
  actual_weight_kg?: number | string | null;
  effective_weight_kg?: number | string | null;
  price_per_unit?: number | string | null;
  price_unit?: string | null;
}

export interface FieldDiffValue {
  changed: boolean;
  before: string | null;
  after: string | null;
}

export interface LineDiffValue {
  addedByOwner: boolean;
  editedByOwner: boolean;
  commodityChanged: boolean;
  beforeCommodityId: string | null;
  quantityChanged: boolean;
  beforeQuantity: string | null;
  unitChanged: boolean;
  beforeUnit: string | null;
  actualWeightChanged: boolean;
  beforeActualWeight: string | null;
  priceChanged: boolean;
  beforePrice: string | null;
}

export interface RemovedLineSummary {
  commodityId: string;
  quantity: string;
  unit: string;
}

export interface OwnerEditDiffSummary {
  hasOwnerEdits: boolean;
  lastEditedAt: string | null;
  lastEditedByUserId: string | null;
  latestRemark: string | null;
  fields: {
    warehouse: FieldDiffValue;
    transactionType: FieldDiffValue;
    referenceNumber: FieldDiffValue;
    vehicleNumber: FieldDiffValue;
    senderName: FieldDiffValue;
    senderCity: FieldDiffValue;
    receiverName: FieldDiffValue;
    receiverCity: FieldDiffValue;
    notes: FieldDiffValue;
  };
  lineDiffsByIndex: LineDiffValue[];
  removedLines: RemovedLineSummary[];
}

function normalizeStr(val: string | null | undefined): string | null {
  const trimmed = (val ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeNum(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function formatUnitWithBag(unit: string, bagWeightKg?: number | string | null): string {
  const bagNum = normalizeNum(bagWeightKg);
  if (unit === 'BAG' && bagNum !== null) {
    return `${unit} (${bagNum} kg)`;
  }
  return unit;
}

function formatActualWeightText(
  actualWeight?: number | string | null,
  actualWeightUnit?: string | null
): string | null {
  const wt = normalizeNum(actualWeight);
  if (wt === null || !actualWeightUnit) return null;
  return `${wt} ${actualWeightUnit === 'METRIC_TONNE' ? 'TONNE' : actualWeightUnit}`;
}

function formatPriceText(
  pricePerUnit?: number | string | null,
  priceUnit?: string | null
): string | null {
  const price = normalizeNum(pricePerUnit);
  if (price === null || !priceUnit) return null;
  return `₹${price.toFixed(4)} / ${priceUnit}`;
}

function readSnapshotParts(snapshot: Record<string, unknown> | null): {
  submission: SnapshotSubmission | null;
  items: SnapshotItem[];
} {
  if (!snapshot) return { submission: null, items: [] };
  const submission = (snapshot.submission as SnapshotSubmission | undefined) || null;
  const items = Array.isArray(snapshot.items) ? (snapshot.items as SnapshotItem[]) : [];
  return { submission, items };
}

function pairSnapshotItems(
  beforeItems: SnapshotItem[],
  afterItems: SnapshotItem[]
): Array<{ after: SnapshotItem; before: SnapshotItem | null }> {
  const usedBeforeIndices = new Set<number>();
  const paired: Array<{ after: SnapshotItem; before: SnapshotItem | null }> = afterItems.map(
    (after) => ({ after, before: null })
  );

  // Pass 1: exact same commodity_id match in order
  afterItems.forEach((after, afterIdx) => {
    const matchIdx = beforeItems.findIndex(
      (b, idx) => !usedBeforeIndices.has(idx) && b.commodity_id === after.commodity_id
    );
    if (matchIdx !== -1) {
      usedBeforeIndices.add(matchIdx);
      paired[afterIdx] = { after, before: beforeItems[matchIdx] };
    }
  });

  // Pass 2: positional fallback for modified commodity_id
  afterItems.forEach((after, afterIdx) => {
    if (paired[afterIdx].before) return;
    if (afterIdx < beforeItems.length && !usedBeforeIndices.has(afterIdx)) {
      usedBeforeIndices.add(afterIdx);
      paired[afterIdx] = { after, before: beforeItems[afterIdx] };
    } else {
      const nextUnused = beforeItems.findIndex((_, idx) => !usedBeforeIndices.has(idx));
      if (nextUnused !== -1) {
        usedBeforeIndices.add(nextUnused);
        paired[afterIdx] = { after, before: beforeItems[nextUnused] };
      }
    }
  });

  return paired;
}

/**
 * Computes field-level and line-level diffs across the owner edit history of a submission
 * (from the first pre-edit employee state to the latest owner-modified state).
 */
export function computeOwnerEditDiffSummary(
  reviews: StockTransactionReview[] | null | undefined,
  currentSubmission?: Partial<StockTransactionSubmission> | null,
  currentItems?: Array<Partial<StockTransactionSubmissionItem> & { commodity_id?: string; commodityId?: string }> | null
): OwnerEditDiffSummary | null {
  if (!reviews || reviews.length === 0) return null;
  const ownerEditReviews = reviews.filter((r) => r.event_type === 'OWNER_EDITED');
  if (ownerEditReviews.length === 0) return null;

  const firstOwnerEdit = ownerEditReviews[0];
  const lastOwnerEdit = ownerEditReviews[ownerEditReviews.length - 1];

  const firstBefore = readSnapshotParts(firstOwnerEdit.before_snapshot);
  const lastAfter = readSnapshotParts(lastOwnerEdit.after_snapshot);

  const beforeSub = firstBefore.submission;
  const afterSub: SnapshotSubmission | null = lastAfter.submission || (currentSubmission as SnapshotSubmission | null) || null;
  if (!beforeSub || !afterSub) return null;

  const diffField = (
    b: string | null | undefined,
    a: string | null | undefined
  ): FieldDiffValue => {
    const bn = normalizeStr(b);
    const an = normalizeStr(a);
    return {
      changed: bn !== an,
      before: bn,
      after: an,
    };
  };

  const beforeItems = firstBefore.items;
  const afterItems: SnapshotItem[] =
    lastAfter.items.length > 0
      ? lastAfter.items
      : (currentItems || []).map((item) => ({
          commodity_id: item.commodity_id || item.commodityId || '',
          entered_quantity: item.entered_quantity ?? 0,
          entered_unit: (item.entered_unit as SnapshotItem['entered_unit']) || 'KG',
          bag_weight_kg: item.bag_weight_kg ?? null,
          actual_weight: item.actual_weight ?? null,
          actual_weight_unit: item.actual_weight_unit ?? null,
          price_per_unit: item.price_per_unit ?? null,
          price_unit: item.price_unit ?? null,
        }));

  const paired = pairSnapshotItems(beforeItems, afterItems);
  const matchedBeforeSet = new Set(paired.map((p) => p.before).filter(Boolean));

  const lineDiffsByIndex: LineDiffValue[] = paired.map(({ after, before }) => {
    if (!before) {
      return {
        addedByOwner: true,
        editedByOwner: true,
        commodityChanged: false,
        beforeCommodityId: null,
        quantityChanged: false,
        beforeQuantity: null,
        unitChanged: false,
        beforeUnit: null,
        actualWeightChanged: false,
        beforeActualWeight: null,
        priceChanged: false,
        beforePrice: null,
      };
    }

    const commodityChanged = before.commodity_id !== after.commodity_id;
    const beforeQty = normalizeNum(before.entered_quantity);
    const afterQty = normalizeNum(after.entered_quantity);
    const quantityChanged = beforeQty !== afterQty;

    const beforeUnitDisplay = formatUnitWithBag(before.entered_unit, before.bag_weight_kg);
    const afterUnitDisplay = formatUnitWithBag(after.entered_unit, after.bag_weight_kg);
    const unitChanged = beforeUnitDisplay !== afterUnitDisplay;

    const beforeActual = formatActualWeightText(before.actual_weight, before.actual_weight_unit);
    const afterActual = formatActualWeightText(after.actual_weight, after.actual_weight_unit);
    const actualWeightChanged = beforeActual !== afterActual;

    const beforePrice = formatPriceText(before.price_per_unit, before.price_unit);
    const afterPrice = formatPriceText(after.price_per_unit, after.price_unit);
    const priceChanged = beforePrice !== afterPrice;

    const editedByOwner =
      commodityChanged || quantityChanged || unitChanged || actualWeightChanged || priceChanged;

    return {
      addedByOwner: false,
      editedByOwner,
      commodityChanged,
      beforeCommodityId: commodityChanged ? before.commodity_id : null,
      quantityChanged,
      beforeQuantity: quantityChanged && beforeQty !== null ? String(beforeQty) : null,
      unitChanged,
      beforeUnit: unitChanged ? beforeUnitDisplay : null,
      actualWeightChanged,
      beforeActualWeight: actualWeightChanged ? beforeActual : null,
      priceChanged,
      beforePrice: priceChanged ? beforePrice : null,
    };
  });

  const removedLines: RemovedLineSummary[] = beforeItems
    .filter((b) => !matchedBeforeSet.has(b))
    .map((b) => ({
      commodityId: b.commodity_id,
      quantity: String(b.entered_quantity),
      unit: formatUnitWithBag(b.entered_unit, b.bag_weight_kg),
    }));

  const remarks = ownerEditReviews
    .map((r) => normalizeStr(r.reason))
    .filter((r): r is string => Boolean(r));

  return {
    hasOwnerEdits: true,
    lastEditedAt: lastOwnerEdit.created_at,
    lastEditedByUserId: lastOwnerEdit.actor_user_id,
    latestRemark: remarks[remarks.length - 1] || normalizeStr(afterSub.owner_remark) || null,
    fields: {
      warehouse: diffField(beforeSub.warehouse_id, afterSub.warehouse_id),
      transactionType: diffField(beforeSub.transaction_type, afterSub.transaction_type),
      referenceNumber: diffField(beforeSub.reference_number, afterSub.reference_number),
      vehicleNumber: diffField(beforeSub.vehicle_number, afterSub.vehicle_number),
      senderName: diffField(beforeSub.sender_name, afterSub.sender_name),
      senderCity: diffField(beforeSub.sender_city, afterSub.sender_city),
      receiverName: diffField(beforeSub.receiver_name, afterSub.receiver_name),
      receiverCity: diffField(beforeSub.receiver_city, afterSub.receiver_city),
      notes: diffField(beforeSub.notes, afterSub.notes),
    },
    lineDiffsByIndex,
    removedLines,
  };
}

export interface ReviewStepChange {
  label: string;
  before: string | null;
  after: string | null;
}

/**
 * Extracts concise per-event changes for a single OWNER_EDITED review timeline row.
 */
export function extractSingleOwnerEditStepChanges(
  review: StockTransactionReview,
  resolveWarehouseName: (id: string) => string,
  resolveCommodityName: (id: string) => string,
  labels: {
    warehouse: string;
    movementType: string;
    referenceNumber: string;
    vehicleNumber: string;
    supplierName: string;
    supplierCity: string;
    customerName: string;
    customerCity: string;
    notes: string;
    commodityLine: string;
  }
): ReviewStepChange[] {
  if (review.event_type !== 'OWNER_EDITED') return [];
  const before = readSnapshotParts(review.before_snapshot);
  const after = readSnapshotParts(review.after_snapshot);
  if (!before.submission || !after.submission) return [];

  const changes: ReviewStepChange[] = [];
  const pushIfChanged = (label: string, bVal: string | null, aVal: string | null) => {
    const b = normalizeStr(bVal);
    const a = normalizeStr(aVal);
    if (b !== a) {
      changes.push({ label, before: b, after: a });
    }
  };

  if (before.submission.warehouse_id !== after.submission.warehouse_id) {
    changes.push({
      label: labels.warehouse,
      before: before.submission.warehouse_id ? resolveWarehouseName(before.submission.warehouse_id) : null,
      after: after.submission.warehouse_id ? resolveWarehouseName(after.submission.warehouse_id) : null,
    });
  }
  pushIfChanged(labels.movementType, before.submission.transaction_type ?? null, after.submission.transaction_type ?? null);
  pushIfChanged(labels.referenceNumber, before.submission.reference_number ?? null, after.submission.reference_number ?? null);
  pushIfChanged(labels.vehicleNumber, before.submission.vehicle_number ?? null, after.submission.vehicle_number ?? null);
  pushIfChanged(labels.supplierName, before.submission.sender_name ?? null, after.submission.sender_name ?? null);
  pushIfChanged(labels.supplierCity, before.submission.sender_city ?? null, after.submission.sender_city ?? null);
  pushIfChanged(labels.customerName, before.submission.receiver_name ?? null, after.submission.receiver_name ?? null);
  pushIfChanged(labels.customerCity, before.submission.receiver_city ?? null, after.submission.receiver_city ?? null);
  pushIfChanged(labels.notes, before.submission.notes ?? null, after.submission.notes ?? null);

  const summarizeItems = (items: SnapshotItem[]) =>
    items
      .map((item) => {
        const name = resolveCommodityName(item.commodity_id);
        const unit = formatUnitWithBag(item.entered_unit, item.bag_weight_kg);
        const actual = formatActualWeightText(item.actual_weight, item.actual_weight_unit);
        const price = formatPriceText(item.price_per_unit, item.price_unit);
        const parts = [`${name}: ${item.entered_quantity} ${unit}`];
        if (actual) parts.push(`Actual ${actual}`);
        if (price) parts.push(price);
        return parts.join(' · ');
      })
      .join('; ');

  const beforeSummary = summarizeItems(before.items);
  const afterSummary = summarizeItems(after.items);
  if (beforeSummary !== afterSummary) {
    changes.push({
      label: labels.commodityLine,
      before: beforeSummary || null,
      after: afterSummary || null,
    });
  }

  return changes;
}
