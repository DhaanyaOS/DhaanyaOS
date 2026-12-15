export interface WarehouseHistoryExportEntry {
  commodityName: string;
  direction: 1 | -1;
  enteredQuantity: number;
  enteredUnit: string;
}

export interface WarehouseHistoryExportTransaction {
  documentNumber: string;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transactionDate: string;
  vehicleNumber: string | null;
  supplierName: string | null;
  customerName: string | null;
  actorName: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  reversalOfDocumentNumber: string | null;
  entries: WarehouseHistoryExportEntry[];
}

export const WAREHOUSE_HISTORY_EXPORT_HEADERS = [
  'Transaction Date',
  'Transaction Direction',
  'Commodity',
  'Employee Name',
  'Quantity',
  'Unit',
  'Supplier / Customer',
  'Vehicle Number',
];

export function buildWarehouseHistoryExportRows(
  transactions: WarehouseHistoryExportTransaction[]
): Array<Array<string | number | Date>> {
  return transactions.flatMap((transaction) => {
    const entries = transaction.entries.length > 0 ? transaction.entries : [null];
    return entries.map((entry) => {
      let direction: string;
      if (transaction.transactionType === 'OPENING') {
        direction = 'Opening balance';
      } else {
        const movement =
          entry?.direction === 1
            ? 'Inward'
            : entry?.direction === -1
              ? 'Outward'
              : transaction.transactionType === 'INWARD'
                ? 'Inward'
                : 'Outward';
        direction =
          transaction.transactionType === 'REVERSAL'
            ? `${movement} (reversal)`
            : transaction.status === 'REVERSED'
              ? `${movement} (reversed)`
              : movement;
      }

      return [
        new Date(`${transaction.transactionDate}T00:00:00.000Z`),
        direction,
        entry?.commodityName || '',
        transaction.actorName,
        entry?.enteredQuantity ?? '',
        entry?.enteredUnit || '',
        transaction.supplierName || transaction.customerName || '',
        transaction.vehicleNumber || '',
      ];
    });
  });
}

export async function collectCompleteHistory<T>(
  fetchPage: (
    offset: number,
    limit: number,
    createdBefore: string
  ) => Promise<{ transactions: T[]; total: number }>,
  batchSize: number
): Promise<T[]> {
  const results: T[] = [];
  for await (const transaction of iterateCompleteHistory(fetchPage, batchSize)) {
    results.push(transaction);
  }
  return results;
}

export async function* iterateCompleteHistory<T>(
  fetchPage: (
    offset: number,
    limit: number,
    createdBefore: string
  ) => Promise<{ transactions: T[]; total: number }>,
  batchSize: number
): AsyncGenerator<T> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
    throw new Error('History export batch size must be from 1 to 100.');
  }

  const createdBefore = new Date().toISOString();
  let total: number | null = null;
  let offset = 0;

  while (total === null || offset < total) {
    const page = await fetchPage(offset, batchSize, createdBefore);
    if (!Number.isSafeInteger(page.total) || page.total < 0) {
      throw new Error('Warehouse transaction history returned an invalid total count.');
    }
    if (total === null) total = page.total;
    if (page.total !== total) {
      throw new Error('Warehouse transaction count changed while the export was being retrieved.');
    }
    if (page.transactions.length === 0 && offset < total) {
      throw new Error('Warehouse transaction export ended before all matching records were retrieved.');
    }
    if (page.transactions.length > batchSize) {
      throw new Error('Warehouse transaction history returned more rows than requested.');
    }
    for (const transaction of page.transactions) {
      yield transaction;
    }
    offset += page.transactions.length;
  }

  if (offset !== total) {
    throw new Error('Warehouse transaction export did not retrieve the complete matching dataset.');
  }
}
