# Preserve the predecessor's method accurately

The 2026 corpus is a **complete machine index**, not a complete manual reading. Carry source provenance into every playbook case. For the pinned snapshot and its coverage, read the [2026 corpus note](../../bounty-cve-corpus-review/references/2026-snapshot.md) and query the full ledgers. Include CNA and ADP metrics with provider and CVSS version; disagreeing scores remain separate observations. A CVE with no usable metric is `unknown`, not informational or low.

## Three levels of method evidence

1. **Source-described investigation:** the first-party advisory or fix includes an explicit setup, comparison, request, code path, or dynamic control. Record exactly what it says and what it does not. [rclone CVE-2026-88013](https://github.com/rclone/rclone/security/advisories/GHSA-486v-q2wf-fp2r) includes a two-listener synthetic-header confirmation and a fixed-code retest. That is a documented proof method.
2. **Fix-supported reconstruction:** the source identifies a guard and a use path, but does not say how the original researcher discovered it. A proposed owner/restricted comparison is **our derived test**, not a method attributed to the reporter. [Jenkins CVE-2026-92130](https://www.jenkins.io/security/advisory/2026-09-16/) describes credential lookup context and its fix, but does not publish a complete discovery transcript.
3. **Analogy only:** a CVE record, title, CWE, keyword label, or secondary summary suggests a lead without a checked first-party mechanism. Keep it in the retrieval queue and out of method instructions until verified.

## Admit a case for the decision it changes

Before adding a case to a playbook, answer four questions from the source: **Who could reach the operation? What value or authority crossed the guard? What protected read or lasting effect was actually shown? Which configuration or control makes that path fail?** If the source gives only a headline, score, or broad impact claim, leave the ID in the ledger for follow-up. If it describes the flaw but not the finder's investigation, label the proposed test as a reconstruction or derived target test. Do not write a plausible sequence as a historical fact.

Choose a new case when it adds a different guard/use mismatch, prerequisite, negative control, or consequence that would change a future probe. Retain sibling IDs in the full ledger even when one case card represents their shared method. A dramatic impact label alone is not novelty; a zero or missing score does not exclude a well-documented method. Preserve conflicting advisory and CNA/ADP scores as separate source claims, then evaluate the target's effect under its own program rules.

Before **using** a case, capture in the target's source note: exact CVE and first-party URL; affected version and deployment; source score, provider, and version; actor and initial authority; attacker-controlled field; guard and later use; proven effect; source-described proof if available; fix and negative control; and a bounded target-specific test labeled as a **derived hypothesis**. A playbook card should retain the prerequisites and limits that change the test, but it is not a current affected-version database: reopen the linked advisory or fix for the exact build before a target probe. Check that the linked source concerns the same CVE, not a prior sibling. A patch demonstrates what changed; it does not by itself prove runtime reachability in another product.

## Compare across severities without copying payloads

Ask what *fact* makes the same mechanism critical in one context and low in another: reachable actor, tenant scope, object sensitivity, downstream token authority, required user action, time window, deployment mode, or actual impact. Preserve those conditions in the target test. Use owned identities, synthetic markers, and the smallest effect proof allowed by the live program. A hypothetical further effect is a new edge to test, never a rating upgrade.

The [FIRST qualitative scale](https://www.first.org/cvss/specification-document) indexes source records. A bounty program may use a different priority system and exclusions. Re-evaluate impact using the [live brief and report verification](../../bounty-report-verification/SKILL.md) after the target's deepest effect is proved.
