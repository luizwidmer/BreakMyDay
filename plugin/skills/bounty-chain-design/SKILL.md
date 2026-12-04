---
name: bounty-chain-design
description: Compose verified, in-scope security primitives into a plausible exploit chain with explicit authority handoffs and falsifiers. Use when a single observed weakness may enable another; not to inflate impact from hypothetical steps.
---

# Bounty Chain Design

Treat a chain as a graph of **actual capabilities**. Every edge must explain how an output from one step becomes an input to the next under the same effective attacker authority. Literature can suggest edges, but only target evidence proves them. Start with the live program's chain and stop rules from `bug-bounty-research`.

Work backward from a high-value outcome to the exact receiving prerequisite, then look for a confirmed small primitive that can supply it. Also work forward from each observed primitive: which feature accepts its output, under whose authority, and what new capability would result? Test the earliest uncertain handoff first. A path with one attacker-controlled artifact crossing two different authority domains is more promising than several symptoms of one failed check.

Once a primitive is observed in an authorized lab, choose its strongest reachable consumer and run one bounded handoff check before expanding the hypothesis graph. If the consumer requires a fresh owner action, a credential the attacker lacks, or a disabled feature, record that blocker and move to another consumer. Do not spend a campaign repeatedly elaborating a chain whose first uncertain edge has not been measured.

## Build the chain

1. List observed primitives separately from guesses. For each, record actor, permission, controlled input, exact output or durable effect, target object, and owner/restricted controls. Include normal product capabilities so an authorized step is not mislabeled a vulnerability.
2. Draw only compatible handoffs. Identify the transferred **object, token, URL, data, state, or delegated principal** and whether the next feature accepts it without a new privileged action. If a researcher must supply an owner key, manually publish data, approve a tool, or change a policy, mark that as setup and stop treating the edge as attacker-achievable.
3. If both features and a concrete handoff exist, try a mechanism-changing composition from the [chain lenses](references/chain-lenses.md). Seek a new boundary crossing, not multiple symptoms of one root cause. Write the earliest edge that could fail and the observation that would falsify the whole chain.
4. Pick the least invasive proof that closes that edge with owned accounts and synthetic markers. Confirm state before and after, including denied or revoked states. If the program asks for early reporting after initial access, stop expansion there; do not pursue credentials or internal services beyond its rules.

Output a compact graph and ledger: **edge | produced capability | receiving feature | effective principal | required prerequisite | observed / inferred / denied | next bounded check**. Report only the deepest *verified* effect. An exposed file name is not file contents; a file read is not token use; an outbound request is not response access; a tool proposal is not execution. Send a proven report through `bounty-report-verification`.
