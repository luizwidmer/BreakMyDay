# Source notes for Bug Bounty Research

The initial suite uses original wording and a narrow set of ideas from two repositories reviewed on 2026-11-07. The later CVE research uses a dated official record snapshot and first-party advisories. Local clones are review material, not installed skills or executable dependencies.

| Source | Reviewed revision | License | Ideas retained |
| --- | --- | --- | --- |
| [OWASP Agentic Skills Top 10](https://github.com/OWASP/www-project-agentic-skills-top-10) | d6f7d7d0de314f52a83a85d1828e06ab096e595c | CC BY-SA 4.0 | Review skill instructions, scripts, hooks, configuration, permissions, and mutable references; test actual authority changes and runtime differences. See checklist.md, ast05.md, ast06.md, and ast10.md in that revision. |
| [mukul975/Anthropic-Cybersecurity-Skills](https://github.com/mukul975/anthropic-cybersecurity-skills) | 54a798831d2266a3ca61ce68a7acb80b81160d57 | Apache 2.0 | A small actor/object/operation matrix, controlled A/B object testing, workflow invariants, and MCP tool-description review. See testing-for-broken-access-control, testing-api-for-broken-object-level-authorization, testing-for-business-logic-vulnerabilities, and auditing-mcp-servers-for-tool-poisoning. This is an independent community repository, not an Anthropic publication. |

The OWASP project describes itself as under development, so its categories are prompts for hypotheses rather than program scope or proof. The community repository's examples sometimes treat a successful HTTP status as a vulnerability, suggest broad request sweeps, or install unpinned tooling; none of those practices were adopted. No scripts, commands, hooks, dependencies, or external skill instructions from either repository were installed or executed.

A dated official [CVE List V5](https://github.com/CVEProject/cvelistV5) review informs the [screening method](../../bounty-cve-corpus-review/references/2026-snapshot.md). Record counts and search labels are historical navigation aids; first-party advisories and fixes are required for a mechanism claim. No CVE record implies a flaw in an unrelated target. Generated corpus files and private review notes are not included in this plugin.
