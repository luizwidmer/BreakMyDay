# Research modes

Choose the mode from the user's concrete request and record it in task metadata. The graph store accepts `offline`, `owned_lab`, and `production`. The research constraints below are instructions to Codex workers; they do not enforce network isolation. Verify the available tool permissions and actual destination before a request. Creating a task in any mode starts no worker and sends no target request.

## Offline attacker-path triage

Use supplied source, product notes, the current goal, and the complete prior-attempt ledger. Do not contact targets, browse, run scanners, or execute supplied code for this task. Generate a short portfolio of distinct attacker outcomes. For each, state foothold, controlled state, consumer, authority handoff, expected denial, source support, owner/restricted controls, one bounded future falsifier, next same-actor move, and distinction from prior attempts. Rank by impact, distinctness, proof cost, and scope certainty. Select one decision-changing future test or say `no lead`. Record candidate paths as hints or open intents, not findings.

## Offline CVE mechanism transfer

Use a completed packet with two or three first-party-supported CVE cases from different failure mechanisms and source-backed target facts. A bare CVE ID or URL is not mechanism evidence. Do not browse, contact a target, run code, or call network-capable tools in this mode. Separate first-party CVE facts, observed target facts, and inference. Abstract each mechanism's controlled artifact, trusted assumption, transformation, missed check, and observed source-product effect. Produce a direct analogy and a counterfactual changing actor, route, representation, lifecycle state, delegated principal, or cache key. State the expected invariant, precise future proof, controls, falsifier, and prior-art risk. No analogy authorizes testing or establishes target impact.

## Owned isolated lab proof

Require exact lab ownership and isolation, tested build, synthetic actor identities/resources, destination including scheme/host/port, method, request cap, positive/negative controls, health/rollback, stop conditions, and a fresh falsifier. Read the current goal and full prior ledger first; if program-derived, read the live brief for applicable restrictions even though this test uses a lab. Give a worker only the exact destination and bounds. The worker checks owner-allowed and restricted-denied controls, changes one variable, stops at the first decisive result, and inspects the protected value or owner-visible state readback. A next handoff needs a separate permission and budget check. Preserve original synthetic lab proof and hash, then record actual effect or `no lead`.

## Production research

Native Codex workers can undertake bounded production research when the user's request and the *live* program brief authorize the test. First read the current goal, full target attempt ledger, linked evidence, scope, safe harbor, stop, disclosure, and deletion language. Record the attacker outcome, actor, controlled artifact, authority handoff, exact asset and method basis, controls, request cap, falsifier, and prior-attempt difference before dispatch. Separate authorized direct testing from incidental behavior on another asset and from submission eligibility. Do not infer permission from a signed URL or researcher ownership alone. On ambiguous method within a clearly in-scope asset, record the good-faith interpretation and use only the smallest own-data probe if the brief permits it; ambiguous asset scope needs separate resolution. Stop promptly on an unexpected crossing or program stop condition.

Safe harbor informs the risk decision for a good-faith mistake; it does not turn a planned prohibited test into an authorized one. A `stop immediately` rule halts further target requests and enumeration at once. Follow any specific disclosure and deletion deadlines while preserving an existing original proof when the brief permits review.

Use only controlled accounts and data. Inspect the exact effect and preserve the smallest raw material proof in gitignored evidence with actor, target, UTC time, and SHA-256. The user must inspect a production original before redaction or deletion unless the live brief expressly requires earlier deletion. Keep original proof out of graph payloads. A report needs demonstrated attacker capability, current scope and taxonomy review, root-cause and duplicate screening, and the separate report-verification gate.

This Codex-native execution path does not provide the old ARTEX egress guard. The plugin graph does not capture every request or enforce all target boundaries; the lead agent and native tool permissions must maintain recorded bounds. Do not present a graph record as an independent traffic capture.
