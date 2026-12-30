# External audit checkpoints

The local HMAC journal detects record modification but cannot detect deletion of a valid tail without independent evidence. A trusted checkpoint records the journal's record count and head MAC.

While the gateway is running, the operator can retrieve the journal object from the authenticated local /admin/state response (or view it in the dashboard). Copy only its records and head values into a trusted storage location outside the gateway host's write authority. Never store the audit key in a checkpoint. Keep independently authenticated, versioned copies.

Before a later startup, retrieve the most recent independently retained checkpoint and set MCP_GATEWAY_AUDIT_CHECKPOINT to a JSON object with numeric records and the exact 64-character lowercase hex head. The gateway verifies that this prefix exists and matches before serving tools. A missing or rolled back prefix fails startup. With no checkpoint supplied, no external rollback guarantee exists. An older checkpoint cannot prove retention of newer events. This is manual checkpoint import and verification, not a managed external storage service or continuous remote attestation.

Use existing operating-system permissions, backups and retention processes. The local journal caps at 64 MiB and stops authorization when writes fail; automated rotation is not implemented.
