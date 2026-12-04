# BreakMyDay research skills

These bundled skills guide the Codex lead and workers during a requested BreakMyDay research task. The current user's instructions, workspace policy, and live program brief control testing. Loading a skill does not authorize a target request or start a worker.

| Skill | Use |
| --- | --- |
| [artex-codex](artex-codex/SKILL.md) | Plan and dispatch Codex workers and maintain the exploration graph. |
| [bug-bounty-research](bug-bounty-research/SKILL.md) | Lead an authorized research lane from brief through proof and cleanup. |
| [api-pentesting-toolkit](api-pentesting-toolkit/SKILL.md) | Select and verify available API tools. |
| [bounty-agent-tool-boundaries](bounty-agent-tool-boundaries/SKILL.md) | Test actual agent, tool, plugin, and host authority handoffs. |
| [bounty-api-authorization](bounty-api-authorization/SKILL.md) | Test object, function, and property authorization with controlled identities. |
| [bounty-chain-design](bounty-chain-design/SKILL.md) | Connect verified primitives and test the next authority handoff. |
| [bounty-cve-analogies](bounty-cve-analogies/SKILL.md) | Transfer first-party-verified CVE mechanisms into target hypotheses. |
| [bounty-cve-corpus-review](bounty-cve-corpus-review/SKILL.md) | Review source-checked case cards and query a separately supplied CVE corpus. |
| [bounty-oauth-boundaries](bounty-oauth-boundaries/SKILL.md) | Test authorized OAuth/OIDC identity and callback boundaries. |
| [bounty-report-verification](bounty-report-verification/SKILL.md) | Audit impact, evidence, scope, taxonomy, and redaction. |
| [bounty-retrieval-boundaries](bounty-retrieval-boundaries/SKILL.md) | Test retrieval and connector cross-user reads or injected actions. |
| [bounty-severity-sweeps](bounty-severity-sweeps/SKILL.md) | Select evidence-gated severity hypotheses and bounded probes. |
| [bounty-variant-hunting](bounty-variant-hunting/SKILL.md) | Trace source, patch, or binary siblings of a verified mistake. |
| [bounty-workflow-invariants](bounty-workflow-invariants/SKILL.md) | Test replay, reorder, revocation, stale state, and approval flows. |

The CVE case cards and dated snapshot notes are research references, not a live feed or proof that another target is vulnerable. This plugin does not include the generated CVE corpus or full searchable ledgers. The corpus query scripts require a separately supplied complete archive. Reopen primary advisories when version conditions or mechanisms matter.

The plugin includes a [portable tools catalog](../tools/README.md). Check file hashes, dependencies, side effects, and current scope before using a bundled tool. Workspace-specific case scripts and private evidence belong outside a public plugin.
