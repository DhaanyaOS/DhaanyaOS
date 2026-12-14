# Database schema drift

## Stock metadata and pricing

The live Supabase schema was inspected read-only through its PostgREST schema
document. No transaction rows were read, and no SQL or database changes were
executed.

The live schema contains transaction metadata on `stock_transactions`,
including `created_by`, `vehicle_number`, `sender_name`, `sender_city`,
`receiver_name`, and `receiver_city`. `stock_transaction_submissions` contains
`submitted_by` and `approved_transaction_id`, along with its submitted party
and vehicle metadata; it does not use `created_by`. `stock_ledger_entries`
contains `created_by` and the entered quantity/unit fields, in addition to
live pricing metadata.

The checked-in
[`20261210_stock_ledger_schema.sql`](../supabase/migrations/20261210_stock_ledger_schema.sql)
defines the core transaction, submission, and ledger fields but does not define
all of the live party/vehicle and pricing columns. The
[`20261210_stock_posting_rpc.sql`](../supabase/migrations/20261210_stock_posting_rpc.sql)
represents the earlier posting function signatures. The later
[`20261213_stock_metadata_pricing_rpcs.sql`](../supabase/migrations/20261213_stock_metadata_pricing_rpcs.sql)
uses the metadata/pricing columns and explicitly expects their DDL to have been
applied separately; it does not create that column DDL.

Because development and production share the same database, these historical
migrations are intentionally left unchanged. The new
[`20261215_warehouse_stock_history_rpc.sql`](../supabase/migrations/20261215_warehouse_stock_history_rpc.sql)
adds read-only history functions against the confirmed live schema and must be
reviewed before anyone applies it. It has not been applied.
