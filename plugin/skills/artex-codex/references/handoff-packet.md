# Codex worker handoff packet

The planner fills the fields that apply in each `NEXT_INTENTS` worker prompt before dispatch. The bridge stores the planner's concise, nonsensitive intent in the graph and sends the exact prompt to the worker. Keep raw proof and credentials in the workspace's protected locations.

| Field | Required content |
| --- | --- |
| Task and intent | Graph task ID, selected mode, and current task status. The bridge assigns the intent node ID when it applies the planner packet. |
| Model and program | Canonical requested worker model and Standard or Daybreak Blue selection from the intent override or task default. For OpenAI models, confirm this account advertises the exact model and selected program and that Codex accepts that explicit turn request. For `api:` models, require a provider tool-loop check. Record the actual model and provider. If unavailable, do not substitute or change the selected program. |
| Access | Approve for me is the Codex worker default. Full access requires an explicit user GUI choice for that run; never infer it from a graph field or worker prompt. |
| Objective | Specific attacker effect and the protected value or forbidden state that would prove it. |
| Authority | Starting actor and permissions; controlled artifact/state; consumer; expected denial at the handoff. |
| Scope | Live brief source and relevant rule, or owned isolated lab and exact destination; permitted method and request/action cap. |
| Prior work | Current goal, complete attempt ledger, linked notes/evidence, and the new condition or evidence gap. |
| Controls | Owner/authorized positive control, restricted negative control, one changed candidate variable. |
| Falsifier | Result that would close or redirect this path; next same-actor handoff if the primitive works. |
| Completion and bounds | Finite question, decisive proof or falsifier, exact answer that closes the intent, owned data/identities, stop conditions, health or rollback check, and file ownership. Include a cost or time limit only when the user or program set one. |
| Output | Evidence destination, required actor/target/UTC/hash record, concise result and limits for graph and attempt ledger. |

Assign independent intents to separate Codex workers only when they can share the workspace safely. Native OpenAI models use the plugin's Codex app-server route with the selected Standard or Daybreak program; configured `api:` models use the provider route without implied Daybreak access. Tell each worker it is not alone, must not revert others' edits, and must stop at its assigned boundary. The lead chat remains responsible for the scope gate, verified graph facts, attempt ledger, and user communication. It does not rewrite planner-owned worker instructions. If the user's instruction is only to prepare, leave the task paused and do not spawn a worker.

Do not invent a wall-clock cutoff for a running worker. The bounded assignment supplies its end; let the worker return its final result unless the user stops it or an explicit scope, safety, provider, or cost condition requires interruption.

Include every path and rule the worker needs in this packet. A stored model preference does not alter a running agent or prove what model or access program the Codex harness supplied.
