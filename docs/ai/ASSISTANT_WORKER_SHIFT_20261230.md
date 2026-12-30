# Worker shift via AI — release candidate (not deployed)
Base LIVE 25f7bbd14d07ac4547568fb7886ab7c67cb1c2e8.
Separate owner-granted worker_shift scope. One date and existing exact worker. Read minimal status and assigned/linked orders with current shift ID/revision. Explicit arrival/open, attach a further assigned order, explicit departure/close of WHOLE shift. Exact local Yerevan actual date/time and close reason, checks active assignment, no stale/concurrent context, no earlier departure than tasks or WorkLog. All use existing native transaction and signed receipts. Expected preflight rejection does not consume claim. No correction, archive, owner-day, order completion, wages, payroll or finance operations.

Migration v6→v7 only adds worker_shift optional scope; existing grants and data unchanged. Owner must explicitly enable it.

Local synthetic PostgreSQL 17.12 HTTP E2E PASS: open/read, attach, replay receipts, stale/id guards, joint WorkLog via the newly opened worker shift, reject closing before last WorkLog without consuming claim, close signed receipt, revoke, owner day/order/finance unchanged. 854 existing npm tests PASS; 80 adapter tests PASS including 3 new shift tests. Legacy probe missing fixture excluded. No PROD deployment or changes.
