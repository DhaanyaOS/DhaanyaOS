import { z } from 'zod';

export const stockPriceUnitSchema = z.enum(['KG', 'QUINTAL', 'METRIC_TONNE', 'BAG']);
export const stockActualWeightUnitSchema = z.enum(['KG', 'QUINTAL', 'METRIC_TONNE']);

const optionalMetadata = z.string().trim().max(200).nullable().optional();

function positiveDecimalWithin(value: string, decimalPlaces: number, maximumScaled: bigint): boolean {
  const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimalPlaces}})?$`);
  if (!pattern.test(value)) return false;
  const [whole, fraction = ''] = value.split('.');
  const scaled = BigInt(whole) * (10n ** BigInt(decimalPlaces))
    + BigInt(fraction.padEnd(decimalPlaces, '0') || '0');
  return scaled > 0n && scaled <= maximumScaled;
}

export const stockMetadataSchema = z.object({
  vehicleNumber: optionalMetadata,
  senderName: optionalMetadata,
  senderCity: optionalMetadata,
  receiverName: optionalMetadata,
  receiverCity: optionalMetadata,
});

export const stockItemInputSchema = z.object({
  commodityId: z.string().uuid(),
  enteredQuantity: z.string().refine(
    (value) => positiveDecimalWithin(value, 3, 1_000_000_000n),
    'Enter a positive quantity up to 1,000,000 with at most 3 decimal places.'
  ),
  enteredUnit: z.enum(['KG', 'QUINTAL', 'METRIC_TONNE', 'BAG']),
  bagWeightKg: z.string().nullable().optional(),
  actualWeight: z.string().nullable().optional(),
  actualWeightUnit: stockActualWeightUnitSchema.nullable().optional(),
  pricePerUnit: z.string().nullable().optional(),
  priceUnit: stockPriceUnitSchema.nullable().optional(),
  sourceUnregisteredSubmissionId: z.string().uuid().nullable().optional(),
}).strict().superRefine((item, ctx) => {
  if (item.enteredUnit === 'BAG') {
    const weight = item.bagWeightKg;
    if (!weight || !positiveDecimalWithin(weight, 3, 10_000_000n)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['bagWeightKg'], message: 'A positive BAG weight with at most 3 decimal places is required.' });
    }
  } else if (item.bagWeightKg !== undefined && item.bagWeightKg !== null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['bagWeightKg'], message: 'Bag weight is only valid for BAG units.' });
  }

  const hasActualWeight = item.actualWeight !== undefined && item.actualWeight !== null;
  const hasActualUnit = item.actualWeightUnit !== undefined && item.actualWeightUnit !== null;
  if (hasActualWeight !== hasActualUnit) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['actualWeightUnit'],
      message: 'Actual weight and actual weight unit must both be provided or both be NULL.',
    });
  }
  if (hasActualWeight && !positiveDecimalWithin(item.actualWeight!, 3, 1_000_000_000n)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['actualWeight'],
      message: 'Actual weight must be a positive number up to 1,000,000 with at most 3 decimal places.',
    });
  }

  const hasPrice = item.pricePerUnit !== undefined && item.pricePerUnit !== null;
  const hasUnit = item.priceUnit !== undefined && item.priceUnit !== null;
  if (hasPrice !== hasUnit) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['priceUnit'], message: 'Price and price unit must both be provided or both be NULL.' });
  }
  if (hasPrice && !positiveDecimalWithin(item.pricePerUnit!, 4, 999_999_999_999_999_999n)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pricePerUnit'], message: 'Price must be positive with at most 4 decimal places.' });
  }
});

export const approvePriceOverrideSchema = z.object({
  submissionItemId: z.string().uuid(),
  pricePerUnit: z.string().nullable(),
  priceUnit: stockPriceUnitSchema.nullable(),
  actualWeight: z.string().nullable().optional(),
  actualWeightUnit: stockActualWeightUnitSchema.nullable().optional(),
}).strict().superRefine((override, ctx) => {
  const hasPrice = override.pricePerUnit !== null;
  const hasUnit = override.priceUnit !== null;
  if (hasPrice !== hasUnit) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['priceUnit'], message: 'Price and price unit must both be provided or both be NULL.' });
  }
  if (hasPrice && !positiveDecimalWithin(override.pricePerUnit!, 4, 999_999_999_999_999_999n)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pricePerUnit'], message: 'Price must be positive with at most 4 decimal places.' });
  }

  const weightProvidedInOverride = override.actualWeight !== undefined || override.actualWeightUnit !== undefined;
  if (weightProvidedInOverride) {
    const hasActualWeight = override.actualWeight !== undefined && override.actualWeight !== null;
    const hasActualUnit = override.actualWeightUnit !== undefined && override.actualWeightUnit !== null;
    if (hasActualWeight !== hasActualUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['actualWeightUnit'],
        message: 'Actual weight and actual weight unit must both be provided or both be NULL.',
      });
    }
    if (hasActualWeight && !positiveDecimalWithin(override.actualWeight!, 3, 1_000_000_000n)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['actualWeight'],
        message: 'Actual weight must be a positive number up to 1,000,000 with at most 3 decimal places.',
      });
    }
  }
});

export const approveStockSubmissionBodySchema = z.object({
  priceOverrides: z.array(approvePriceOverrideSchema).max(200).optional(),
  remark: z.string().trim().max(2000).nullable().optional(),
}).strict().superRefine((body, ctx) => {
  const ids = new Set<string>();
  for (const [index, override] of (body.priceOverrides || []).entries()) {
    if (ids.has(override.submissionItemId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['priceOverrides', index, 'submissionItemId'], message: 'Each submission item can only have one price override.' });
    }
    ids.add(override.submissionItemId);
  }
});

export const ownerEditStockSubmissionBodySchema = z.object({
  expectedUpdatedAt: z.string().trim().min(1, 'expectedUpdatedAt is required.'),
  warehouseId: z.string().uuid('Invalid warehouse ID.'),
  transactionType: z.enum(['INWARD', 'OUTWARD']),
  referenceNumber: optionalMetadata,
  notes: z.string().trim().max(2000).nullable().optional(),
  remark: z.string().trim().max(2000).nullable().optional(),
  ...stockMetadataSchema.shape,
  items: z.array(stockItemInputSchema).min(1).max(200),
}).strict();

export const directStockTransactionBodySchema = z.object({
  warehouseId: z.string().uuid(),
  transactionType: z.enum(['INWARD', 'OUTWARD']),
  transactionDate: z.string().date(),
  idempotencyKey: z.string().trim().min(1).max(200),
  referenceNumber: optionalMetadata,
  notes: z.string().trim().max(2000).nullable().optional(),
  ...stockMetadataSchema.shape,
  items: z.array(stockItemInputSchema).min(1).max(200),
}).strict();
