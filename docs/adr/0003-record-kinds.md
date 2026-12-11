# 0003. Extend the evidence chain with AUCTUM record kinds

Status: accepted

Rather than a generic `FIELD_EVENT` kind with a type string inside the body, six named kinds were added to `RecordKind` in `src/field/chain.ts`: `PLOT_WALK`, `HARVEST`, `INTAKE_QC`, `AUDIT_FINDING`, `PAYMENT_ATTEST`, `CONTAINER_STUFF`. Named kinds are checked by the compiler and readable in an audit. Inherited kinds stay so existing chain tests and packets still verify.
