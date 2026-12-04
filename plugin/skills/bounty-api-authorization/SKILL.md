---
name: bounty-api-authorization
description: Test an authorized API for object, function, or property authorization failures with controlled identities and exact-value or state proof. Use for BOLA/IDOR, BFLA, BOPLA, or cross-project and cross-tenant API access; not for general endpoint fuzzing.
---

# Bounty API Authorization

Use the current program brief and user authorization to select an exact target. Work only with controlled or program-assigned test accounts, roles, keys, and objects. This skill tests enforcement, not endpoint discovery by volume.

Start with the capability an attacker wants beyond their effective role: bulk or sensitive read, durable write, role change, export, integration action, or cross-tenant control. Trace where the API binds actor, tenant, object, and delegated service identity across request parsing and later jobs. Favor mismatched bindings and state changes that a simple ID swap would miss. If a limited unauthorized effect is confirmed, identify one existing receiving operation that could amplify it under the same attacker authority and test that handoff when authorized.

## Define the boundary

Write one row: **actor and effective role | tenant/project | object owner and fresh ID | method/function/property | expected result | report threshold**. Establish the native permission view, owner-positive result, and restricted actor's own-object control. Confirm that a service key is truly restricted rather than inheriting organization-owner access.

Map where the object ID appears: path, query, body, header, nested resource, or export job. Identify the operation's intended role and any object property protected separately from the object. Choose one high-value row at a time.

## Test one change

- **Object authorization:** capture an authorized request for A's synthetic object, then make B's equivalent request using only the owned A object ID. Compare B's own-object control. Test reads and writes separately.
- **Function authorization:** use B's own object to test a function B should not perform. Confirm the action is forbidden by the product's effective role, not only hidden by its UI.
- **Property authorization:** add or request one protected field on a controlled object. Inspect the stored value or exact response value, including any derived/export view, after the request.
- For a role change or revocation, verify the new role first, then repeat the smallest previously authorized operation in a fresh session. Distinguish stale tokens, propagation delay, and intended sharing from authorization failure.
- For a stateful or asynchronous operation, treat a denial as a response, not proof that nothing changed. Compare the restricted actor's binding and the owner's object before and after denial, then observe any pending callback or follow-on action that could reuse mutated state. Confirm a normal denied control leaves that state intact.

A 200/204, different error, reflected input, object title, or row count is only a lead. A report needs the restricted actor to obtain a protected value or produce a forbidden, durable effect. Capture sanitized request shape, marker/hash, roles, owner and restricted results, and native baseline. Stop if the owner control or claimed effect fails.

After testing, record any false assumption or missing control in the case note; use the core suite's [evolution check](../bug-bounty-research/references/evolution.md) before changing this method.

Adapted from the community repository's [access matrix](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/testing-for-broken-access-control/SKILL.md), [BOLA](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/testing-api-for-broken-object-level-authorization/SKILL.md), and [property checks](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/detecting-broken-object-property-level-authorization/SKILL.md). Use original controlled proof, not upstream status-only heuristics or scripts.
