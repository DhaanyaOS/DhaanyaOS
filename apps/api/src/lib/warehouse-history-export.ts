export interface WarehouseHistoryExportEntry {
  commodityName: string;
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
  'Document Number',
  'Transaction',
  'Employee',
  'Supplier',
  'Customer',
  'Commodity',
  'Quantity',
  'Unit',
  'Vehicle Number',
];

export function buildWarehouseHistoryExportRows(
  transactions: WarehouseHistoryExportTransaction[]
): Array<Array<string | number>> {
  return transactions.flatMap((transaction) => {
    let transactionLabel: string;
    if (transaction.transactionType === 'OPENING') {
      transactionLabel = 'Opening balance';
    } else if (transaction.transactionType === 'REVERSAL') {
      transactionLabel = transaction.reversalOfDocumentNumber
        ? `Reversal of ${transaction.reversalOfDocumentNumber}`
        : 'Reversal transaction';
    } else {
      transactionLabel =
        transaction.status === 'REVERSED'
          ? `${transaction.transactionType} — reversed original`
          : transaction.transactionType;
    }

    const employeeLabel = `${transaction.actorName} (${
      transaction.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin'
    })`;
    const entries = transaction.entries.length > 0 ? transaction.entries : [null];
    return entries.map((entry) => [
      transaction.transactionDate,
      transaction.documentNumber,
      transactionLabel,
      employeeLabel,
      transaction.supplierName || '',
      transaction.customerName || '',
      entry?.commodityName || '',
      entry?.enteredQuantity ?? '',
      entry?.enteredUnit || '',
      transaction.vehicleNumber || '',
    ]);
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
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
    throw new Error('History export batch size must be from 1 to 100.');
  }

  const createdBefore = new Date().toISOString();
  const results: T[] = [];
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
    results.push(...page.transactions);
    offset += page.transactions.length;
  }

  if (results.length !== total) {
    throw new Error('Warehouse transaction export did not retrieve the complete matching dataset.');
  }
  return results;
}
