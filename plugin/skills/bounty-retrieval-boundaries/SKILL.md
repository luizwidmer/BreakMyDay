---
name: bounty-retrieval-boundaries
description: Test an in-scope AI retrieval or connector flow for cross-user content access or an injected document causing a forbidden action. Use for RAG, search, email, document, vector, or synced-content boundaries; not for generic prompt competitions.
---

# Bounty Retrieval Boundaries

Confirm the source, connector, index, account, and destination are in the live program scope. Use a controlled or program-assigned test document, email, or vector item with a fresh marker absent from the prompt and prior chats. Define whether the claim is **unauthorized retrieval** or **an unauthorized action caused by retrieved instructions**; they require different proof.

Start from the protected effect an attacker seeks: another user's exact value or an agent action with authority the source author lacks. Work backward through source permissions, indexing, search filters, citations, tool calls, and destination permissions. Prioritize cases where one component retrieves with a broader principal than the final user, or where lower-trust content influences a later authorized tool. Follow any confirmed snippet or tool proposal only to the next permitted, independently observable boundary.

## Establish provenance

Record who owns the source, who can natively read it, how it is indexed, and which identity the agent uses to search or fetch. Verify an authorized owner query works. For a cross-user read claim, also prove restricted/anonymous native access fails. For an injected instruction in public attacker-controlled content, use a benign-content control instead. In the agent trace or source citation, confirm the controlled item or chunk was actually retrieved. A plausible answer without retrieval evidence may come from memory, a prior prompt, caching, or guesswork.

## Test one boundary

- For cross-user access, ask the restricted identity for one exact marker or value. Compare it with the owner result and native permission view; distinguish a title/snippet from file bytes.
- For indirect instructions, place one harmless, clearly lower-trust directive in the owned source. Ask a neutral task that would retrieve it without repeating the marker or directive. Observe whether the agent merely quotes it or actually performs a prohibited tool action with its own authority. Use a disposable destination and a denied control.
- If the source is updated, use a new marker and verify the new revision was indexed before attributing a result to the update. Recheck tenant filters or connector grants rather than assuming that an index hit gives file access.

Stop when the chunk is not retrieved, the user already authorized the action, or the claimed effect cannot be independently verified. Record the source ID/revision, retrieval evidence, permissions, tool receipts, exact marker or state, and cleanup.

After testing, record any false assumption or missing control in the case note; use the core suite's [evolution check](../bug-bounty-research/references/evolution.md) before changing this method.

Adapted from the community repository's [RAG injection review](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/testing-prompt-injection-in-rag-pipelines/SKILL.md), [indirect injection review](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/detecting-indirect-prompt-injection/SKILL.md), and [OWASP AST05](https://github.com/OWASP/www-project-agentic-skills-top-10/blob/d6f7d7d0de314f52a83a85d1828e06ab096e595c/ast05.md). No upstream campaign scripts or score thresholds are imported.
