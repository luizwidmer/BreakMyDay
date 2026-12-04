---
name: bounty-workflow-invariants
description: Test a permitted business workflow for skipped, replayed, reordered, stale, or pre-approval actions and prove the lasting state. Use for invitations, revocation, one-time links, approvals, scheduled jobs, or similar stateful flows; not for broad API fuzzing.
---

# Bounty Workflow Invariants

Select an in-scope workflow and write its expected invariant before interacting with it: **which actor may cause which transition, in which state, and what must remain impossible afterward**. Use disposable accounts and objects, and check the program's rate, billing, and stop rules.

Model the attacker's desired final state first: retained access after revocation, completed action without approval, reuse of a consumed capability, or an early side effect that survives denial. Search for authority checks that happen before a queue, callback, propagation delay, or multi-step operation and may no longer describe the actor when the effect occurs. Test the state transition that could create the final effect, then independently read the resulting state.

## Map and control

List the few states that matter, such as draft → pending approval → approved or denied → completed, or invited → accepted → revoked. Record the owner, role, object ID, and observable backend state. Run one normal owner path to prove the fixture works. Establish a restricted or denied path with a fresh marker.

## Vary one transition

Choose one plausible failure: skip a step, replay a one-time action, reorder two requests, use a stale invite or role, repeat after revocation, or cause a first side effect while a later step waits for approval. Hold everything else constant. Use bounded concurrency only when the brief allows it and the invariant genuinely depends on a race.

Inspect the actual object before the action, while approval is pending, after denial or revocation, and after any propagation window. Confirm the durable effect through an independent owner readback or native product view. A queued job, successful status, UI message, or request trace alone does not prove a state violation. For compound operations, identify exactly which sub-action completed and which was denied; do not claim the entire workflow bypassed approval if only an earlier create succeeded.

Record the minimum sequence, timestamps, state changes, roles, and cleanup. Stop when the normal control or expected invariant is uncertain, and do not convert a documented product behavior into a finding.

After testing, record any false assumption or missing control in the case note; use the core suite's [evolution check](../bug-bounty-research/references/evolution.md) before changing this method.

Adapted from the community repository's [business-logic workflow](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/testing-for-business-logic-vulnerabilities/SKILL.md) and [backend-state verification](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/exploiting-race-condition-vulnerabilities/SKILL.md). No upstream burst scripts are used.
