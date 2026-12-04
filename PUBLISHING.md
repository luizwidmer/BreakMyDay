# Public listing preparation

BreakMyDay is a local-executor plugin with a stdio MCP server and a local SQLite
graph. Under the current [desktop-only deployment rules](https://developers.openai.com/plugins/deploy/desktop-only),
the public path is a **Desktop only** listing. Submission of a local MCP plugin
requires an approved partner organization and OpenAI allowlisting. A web and
mobile listing would require a hosted HTTPS MCP server, which is a different
architecture from this local build.

## Before submission

- Obtain the partner allowlisting and the publisher's Apps Management Write
  permission. Complete publisher identity verification.
- Confirm the listing name, icon, description, category, and examples against
  the [plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines).
  In particular, review the broken-sun mark for visual similarity to OpenAI's
  Daybreak mark and explain external provider credentials and data flow clearly.
- Supply a public website, support contact, privacy policy, terms, demo video,
  release notes, and reviewer access as required by the
  [submission process](https://developers.openai.com/plugins/deploy/submission).
  These publisher-owned details are not included in the package yet.
- Install the built package in a fresh ChatGPT desktop environment and perform
  the cases below. Record the host version, outcome, and any screenshots or
  logs. Source-level tests and the local Codex preview do not establish this
  host-level result.

## Suggested review cases

These are **test plans, not passing test results**. Use synthetic, owned data.

| Case | Expected result |
| --- | --- |
| Ask the main chat to investigate a scoped synthetic lab | Chat creates or reuses a task, relays a planner proposal to a bounded worker, and gives a digest on request |
| Create a task in Model settings | Task starts paused; no worker starts |
| Open the exploration, coverage, Findings, and Activity views | Saved nodes, finding lineage, and recent events display without changing state |
| Choose separate eligible planner and worker models | Saved roles display the requested models and programs |
| Override one worker intent with another configured model | Only that intent uses the override |
| Run a bounded offline worker with Approve for me | Job shows the actual provider/model and approval state |
| Enter a credential-like value in a graph payload | Save is rejected; secret is not shown in the graph |
| Try to launch while the task is paused | No worker starts; UI explains the required status |
| Choose Full access but decline the native confirmation | No Full access worker starts |

Once the host checks pass, fill the publisher fields and submit for review. A
public GitHub repository or a private plugin release does not itself make the
plugin available to everyone in ChatGPT.
