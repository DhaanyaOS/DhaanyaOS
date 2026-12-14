import { z } from 'zod';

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

const offsetSchema = z.preprocess(
  (value) => (typeof value === 'string' || typeof value === 'number' ? value : Number.NaN),
  z.coerce.number().int().min(0).max(1_000_000_000)
);

export const warehouseHistoryQuerySchema = z
  .object({
    commodityId: z.string().uuid().optional(),
    employeeId: z.string().uuid().optional(),
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    supplier: optionalFilterText,
    customer: optionalFilterText,
    direction: z.enum(['INWARD', 'OUTWARD']).optional(),
    offset: offsetSchema.optional().default(0),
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

export type WarehouseHistoryQuery = z.infer<typeof warehouseHistoryQuerySchema>;

