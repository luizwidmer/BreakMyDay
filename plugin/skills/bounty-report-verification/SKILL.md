---
name: bounty-report-verification
description: Draft, format, or audit a bug bounty report against raw proof, live program rules, and current taxonomy before saving or submitting it. Use when preparing a submission, improving a report's presentation, reviewing reportability, or correcting an existing report; not for broad vulnerability discovery.
---

# Bounty Report Verification

Produce a report that a triager can reproduce without trusting the researcher's interpretation. The live program brief controls what may be tested and reported. This skill adds a verification gate to `bug-bounty-research`; it does not authorize new probes, disclosures, or submission.

Lead with the attacker path: starting authority, controlled artifact or state, each trust handoff, and the deepest observed protected effect. State the high-impact customer consequence in concrete terms and separate it from any untested escalation. If a material gap blocks a stronger claim, identify the one smallest permitted proof that would resolve it and return that decision to the research workflow. Keep the report focused on the distinct capability, not a defensive checklist or a speculative critical label.

## Establish the record

1. Read the current signed-in program brief, including target assets, required accounts, exclusions, known issues, stop and notification rules, attachment rules, and any reporting deadline. Record its review date. Check the current Bugcrowd VRT entry if using Bugcrowd; use an existing category and variant and distinguish the taxonomy from an estimated priority.
2. Collect the **raw** requests, responses, screenshots, state readbacks, and contemporaneous test log. Distinguish a saved response from a script assertion, a filtered list from a complete inventory, and a script viewed later from the version that actually ran. Preserve a run-time script hash when available. Treat prior summaries, drafts, agent critiques, and screenshots of model claims as leads until reconciled with raw observations. Keep credentials and unrelated personal data out of the report.
3. Identify existing submissions and known issues with the same root cause. State what this proof adds if a related report was rejected or marked duplicate. Do not turn a narrower within-service result into cross-customer impact.

## Verify in both directions

Build a short claim ledger for every material sentence affecting the vulnerability, scope, severity, or reproduction:

| Claim | Exact raw source and field/frame | Actor and control | Status |
| --- | --- | --- | --- |
| What happened | File/URL and response or state readback | Who could do it, and who could not | Verified / inference / unsupported / contradicted |

- First go **evidence → report**: enumerate the actual positive control, denied control, fresh marker, request or action, response, and independent effect. Note missing controls and alternate explanations. A status code or UI message alone proves only that response; a lasting change needs a separate owner readback.
- Then go **report → evidence**: trace each material assertion to its exact source. Check the actor, effective role, target, request method, path, flags, status, response body, timestamps, and state before/after. Distinguish an ACL grant from a complete ACL inventory; a soft delete from a permanent one; an attempted action from an observed effect; a documented contract from confirmed implementation intent. Quantifiers such as **only**, **sole**, **complete**, **all**, **permanent**, and **arbitrary** need evidence covering the whole claimed set or behavior. Do not borrow proof from a related run with different identities or configuration.
- Rewrite unsupported or contradicted claims as precise observations or explicit uncertainty. If the report's core unauthorized capability is unproved, mark the report **not ready**. Do not fill an evidence gap with confident prose.

## Challenge the conclusion

For a formal report, use an independent reviewer when one is available. Give them the program rules, raw artifacts, and proposed report, without the desired verdict. Have them try to falsify the effective authority, target ownership and existence, claimed effect, API semantics, and impact or novelty. Compare the demonstrated capability with what the actor already had through other paths. Resolve every material objection with raw evidence or narrow the claim; do not treat the reviewer's approval as evidence. If no reviewer is available, record that limitation and perform a fresh adversarial pass yourself. After changes, repeat the report → evidence pass over the **whole final report**, not only the edited paragraph.

For a chain, verify each boundary with the identity that actually crosses it. Separate researcher-provided privileged setup from target behavior. Stop expansion when the brief says to report promptly or when further testing would cross scope.

## Write for the triager

Give the report a clear reading path. Lead with the unauthorized capability and its demonstrated customer effect, then state the tested build and configuration, attacker authority, required preconditions, and scope limits. Separate these from any potential downstream effect. A useful shape for a complex report is **Summary → Tested configurations → Reproduction → Observed proof and controls → Limits → Fix direction**; adapt it to the finding and the program's form rather than forcing empty sections.

Make the reproduction runnable by someone who did not attend the research. Use one continuous, numbered sequence with explicit actor, request or UI action, expected result, and independent readback at the decisive step. Name which setup actions need owner privileges and which action uses the restricted actor. Include the smallest self-contained PoC or request shape, with placeholders explained before use. Keep real credentials, private identifiers, and unrelated data out of the shared text. Where a race or state transition matters, state the trigger, bound, and observed success rate; never present a lucky run as deterministic.

Make the page easy to scan without thinning the proof. Use short paragraphs and descriptive headings; use a table for build/configuration or control comparisons, and fenced code blocks for commands and exact response excerpts. Put the exact protected value or state change next to the control that establishes it. For a complex chain, pair the inline PoC with sanitized, contemporaneous raw readbacks or logs and the runnable fixture when the program allows attachments; link each file to the claim it verifies. An inline result excerpt and hashes of local files alone may still be treated as unverified assertions. If files cannot be attached, preserve enough exact evidence inline and state what a reviewer can independently reproduce. Attachments do not replace complete setup and steps. Do not replace a demonstrated effect with a status code, a screenshot of a claim, or a large unannotated transcript. Avoid duplicate step numbers, broken nesting, decorative emphasis, and claims hidden in footnotes.

Before saving, inspect the **rendered** form as a new reader: verify heading hierarchy, numbered steps, tables, code fences, wrapping, links, and attachment labels, then compare its material claims against the claim ledger. The local draft, saved form, and final submission should agree on the title, tested configurations, observations, and limitations. If the platform renders Markdown poorly, simplify the layout while preserving every material fact.

## Final form gate

Review the rendered submission, including title, asset, URL, taxonomy, prerequisites, minimal reproduction, controls, observed result, limits, impact, and attachments. Verify that attachments exist, are legible, redacted, and allowed by the brief. Keep the report concise enough to separate proof from inference. Before clicking submit, compare the rendered body with the reviewed local text; check for new unsupported wording, placeholders, and secrets. Record whether it is a **draft**, **submitted**, or **amended** report, with its actual URL and receipt time. Reconcile sibling notes and indexes so they do not retain a contradictory status.

If an error is found after submission, post one focused, transparent correction that names the inaccurate statement, the narrower proven fact, and the unchanged result. Audit the remaining body before posting so corrections are consolidated. Preserve the original evidence and the correction history.
