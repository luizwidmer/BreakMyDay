# Research operating model

This model helps maintain several distinct, inexpensive security hypotheses while reserving full proof work for the candidates that survive a decisive test. Current user instructions, the local workspace policy, and each live program brief take precedence.

## Choose an attacker path

Start with a specific unauthorized outcome: protected data access, unauthorized control, durable state change, or a cross-boundary action. Work backward to a realistic low-privilege actor and the artifact or state they can control. Map the consuming component, its authority, the expected denial, and the effect that would prove success. Then test the handoffs forward, one at a time.

Favor seams where authority is delegated, representations differ, stale state survives revocation, or an early side effect occurs before a later guard. A CVE or prior report is a source of test ideas, not evidence that the current target is vulnerable. Rate a result by its observed effect.

## Keep a small portfolio

For each candidate, record:

| Field | Question |
| --- | --- |
| Scope basis | Which live brief text permits the proposed method and asset? |
| Actor and boundary | Who controls what, and what should be denied? |
| Attacker effect | Which customer or service outcome would matter? |
| Falsifier | What small result would close or redirect the idea? |
| Proof cost | What controlled accounts, setup, time, and risk are needed? |
| Prior art | Could the same root cause already be known? |
| Next step | What is the smallest useful permitted test? |
| Next handoff | If the primitive works, what can the same actor actually do next? |

Include candidates with different trust boundaries. Try counterfactuals that change actor, tenant, route, lifecycle state, parser representation, delegated principal, or cache key. Stop growing a chain when attacker control, receiver reachability, or required authority is absent. Do not turn an unverified chain into a high-impact claim.

## Proof and report

Verify the starting authority, normal allowed and denied paths, the exact protected value or forbidden action, and an independent readback when lasting state matters. Preserve the smallest raw proof in private, gitignored evidence storage. For a production proof, follow the [policy's original-inspection gate](workspace-policy-snapshot.md) before redaction or deletion. Check the live brief, known issues, taxonomy, and report completeness before submission. A prompt-disclosure rule may require a narrower report before impact can be fully tested; state that limit.

Compare the observed capability with the actor's baseline permissions. A differing route or response is only a lead until it shows additional access or change. Treat duplicate risk, uncertain triage, and uncertain reward as decision costs; they are not evidence for or against the technical claim. Track distinct controlled effects and the time spent, not report count alone.

## Practical pivots

| Signal | Next decision |
| --- | --- |
| A class is crowded with the same root cause | Try a different authority handoff or product workflow. |
| An API denies a request | Check permitted owner-visible state for an earlier side effect. |
| An operation has create and update phases | Control and inspect each phase separately. |
| A source or CVE match lacks a target effect | Run a bounded, authorized falsifier if feasible; otherwise keep it as a lead. |
| A proof is difficult to reproduce | Provide precise steps and sanitized, independently inspectable evidence where allowed. |

The [research policy](workspace-policy-snapshot.md) governs execution. Target-specific authorization and stop instructions always control individual tests.
