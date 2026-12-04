---
name: bounty-oauth-boundaries
description: Test an authorized OAuth or OIDC integration with controlled test accounts, authorized clients, and callback endpoints for account, token, redirect, scope, or revocation boundary failures. Use for in-scope identity programs; not for credential phishing or unrelated accounts.
---

# Bounty OAuth Boundaries

Confirm that the live program includes the identity provider, client, callback domain, and flow being tested. Use only controlled or program-assigned test accounts and owned or explicitly authorized clients. Read the provider's current implementation guidance; generic OAuth examples do not establish this provider's expected behavior.

Begin with an attacker outcome such as wrong-account binding, token use across audience or tenant, unauthorized scope, or access surviving revocation. Trace every principal change from browser to client, authorization server, callback, and resource server. Favor seams where a code, token, state value, account link, or delegated client identity is checked in one context and consumed in another; confirm the final controlled account or resource effect.

## Model one flow

Record the four parties: user, client, authorization server, and resource server. Capture the intended callback origin, client ID, scopes, token audience, state, PKCE verifier, and OIDC nonce when applicable. Keep codes and tokens out of shared notes. Establish a valid owner flow and a denied or mismatched control before varying anything.

Choose one boundary at a time: callback binding, code-to-client binding, state or nonce correlation, PKCE verification, token audience and scope enforcement, account linking, consent, refresh, or revocation. Change only the controlled value under test. Do not try arbitrary third-party redirect domains or accounts.

## Require an effect

An accepted redirect string, issued code, absent optional field, or unusual error is a lead, not a compromise. Prove the code or token can be redeemed or used in a way that crosses the stated boundary, with a controlled account or resource. For login CSRF or account confusion, show the wrong account actually became linked or authenticated. For scope or audience bypass, show the unauthorized resource action. For revocation, test the exact old credential only after the product reports the change.

Record the flow state, sanitized parameters, expected denial, provider response, and controlled final effect. Stop if the relevant owner flow fails or if the brief prohibits token testing. Revoke disposable clients and credentials under the user's cleanup plan.

After testing, record any false assumption or missing control in the case note; use the core suite's [evolution check](../bug-bounty-research/references/evolution.md) before changing this method.

Adapted from the community repository's [OAuth implementation checks](https://github.com/mukul975/anthropic-cybersecurity-skills/blob/54a798831d2266a3ca61ce68a7acb80b81160d57/skills/testing-oauth2-implementation-flaws/SKILL.md). Its status-only redirect and state heuristics are not proof; no upstream scripts are imported.
