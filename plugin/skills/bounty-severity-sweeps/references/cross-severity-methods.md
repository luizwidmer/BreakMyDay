# Cross-severity method distillation

Use this after reading a relevant severity playbook. These are **research questions**, not claims that two products share code or that one observed primitive already forms a chain. The linked project and vendor sources establish the historical mechanism; a target test must independently establish its own configuration, attacker authority, effect, and receiving feature.

Select a move by the target's desired attacker outcome and the handoff needed to reach it, not by the source case's score. Translate it into a changed actor, state, representation, or delegated principal on an actual target feature, with a control and falsifier before probing.

## Select methods for decision value

An exemplar earns space here when its first-party source identifies a precise guard, handoff, or state transition; states prerequisites and a limiting case; supports a controlled owner/restricted comparison; and adds a distinct test decision. Prefer an unusual but portable failure over another example of generic injection or missing authorization. The [complete searchable ledger](../../bounty-cve-corpus-review/references/query-ledger.md) remains the source inventory: score bins, machine labels, rare cases, and lexical neighbors are review queues, not a permanent top-N shortlist or proof of a common root cause. Reopen a selected first-party source before using its method.

Similar-looking cases stay separate when they change the test. A static per-user content cache in [Open WebUI](https://github.com/open-webui/open-webui/security/advisories/GHSA-3wp3-xxj9-5jqq) calls for a cold/warm, two-user comparison; an authentication-verdict cache in [Apache CXF](https://cxf.apache.org/security-advisories.data/CVE-2026-97468.txt?api=v2&modificationDate=1791535537000&version=1) calls for invalid-token rejection before and acceptance after a colliding valid entry. A [rclone](https://github.com/rclone/rclone/security/advisories/GHSA-486v-q2wf-fp2r) synthetic-header arrival proves redirect data movement; an [Onyx](https://github.com/onyx-dot-app/onyx/security/advisories/GHSA-q62f-rv3h-f822) OAuth bearer appearing in another user's listing raises a different credential boundary. [SandboxJS](https://github.com/nyariv/SandboxJS/security/advisories/GHSA-7x3h-rm86-3342) changes a key between check and use; [LXD](https://github.com/canonical/lxd/security/advisories/GHSA-v989-qw7w-xvg4) adds dangerous configuration after an early check. Their abstract invariant is shared, but the probe, proof, and falsifier differ. Other verified siblings remain queryable without repeating a card merely to increase the count.

## Reusable moves

### 1. Follow effective authority through a helper

The question is **whose permission the final operation uses**, after a connection, token, helper, or shared client has been selected. [Consul MCP Server, CVE-2026-16326](https://discuss.hashicorp.com/t/hcsec-2026-24-multiple-vulnerabilities-impacting-hashicorp-consul-mcp-server/77612) describes a client reused across authenticated requests in stateless mode. [Gitea, CVE-2026-117685](https://blog.gitea.com/release-of-28.3.0/) describes a helper consulting the user's broader access rather than a public-only package token. [Langflow, CVE-2026-105699](https://github.com/langflow-ai/langflow/security/advisories/GHSA-4hmc-cfm3-w43c) authorizes an MCP connection before a later resource URI chooses a separately owned file. These are distinct implementations of authority being fixed too early or widened later.

**Derived target check:** with two owned principals and disjoint markers, record the entry authority and the authority at the final object operation. Compare fresh versus reused client, restricted versus full token, and own versus foreign resource URI only where those paths exist. A connection succeeding, a token being accepted, or an object name appearing is a smaller observation; the upgrade needs exact protected bytes or a forbidden durable action. A per-operation check under the effective token falsifies the proposed edge.

### 2. Bind an attestation to the value it attests

[Pocket ID, CVE-2026-115770](https://github.com/pocket-id/pocket-id/security/advisories/GHSA-rm8c-2cv8-jwf6) shows an email-verification token tied to a user but not the current email: changing the email before redemption could mark a new address verified. The advisory limits downstream account takeover to relying parties that auto-link by verified email; those using stable `sub` do not inherit that effect. [Grafana, CVE-2026-21725](https://grafana.com/security/security-advisories/cve-2026-21725/) shows a narrower stale-authority window after deletion and recreation with the same UID on the same pod.

**Derived target check:** save the exact subject, mutable value, object version, and issuance time in a two-account test. Change one value, then attempt redemption or reuse and independently inspect the resulting state. A stale flag or UID collision is the entry point; a stronger claim needs a receiving login, ownership, or deletion action that actually trusts it. Value/version binding or expiry at use falsifies the transfer.

### 3. Compare the value checked with the value used

[SandboxJS, CVE-2026-25641](https://github.com/nyariv/SandboxJS/security/advisories/GHSA-7x3h-rm86-3342) checked a mutable property key and later consumed a different coercion of that key. [Vikunja, CVE-2026-55064](https://github.com/go-vikunja/vikunja/security/advisories/GHSA-44v6-7fxq-vgf4) guarded nonzero parent changes while explicit zero still persisted. [GitHub CLI, CVE-2026-64655](https://github.com/cli/cli/security/advisories/GHSA-mm27-mwq9-fr5g) treated a signer name as a regular expression in one verifier route while other flags used exact matching. [LXD, CVE-2026-63297](https://github.com/canonical/lxd/security/advisories/GHSA-v989-qw7w-xvg4) checked sparse instance configuration before a cross-project copy merged source configuration containing restricted flags. The common question is whether validation and execution operate on the same stable, complete value; the preconditions and effects differ.

**Derived target check:** map each parse, normalization, coercion, default, and persistence point. Change one representation at a time with synthetic values; compare the guarded route with the later consumer and an exact-match control. A parser disagreement alone is a lead. Prove a protected state change or exact unauthorized read before assigning an impact. A single canonical value used by both guard and operation falsifies the mismatch.

### 4. Carry isolation context across reuse and continuation

[Kubeflow, CVE-2026-88982](https://github.com/kubeflow/pipelines/security/advisories/GHSA-2xwh-426q-42c5) describes a legacy V1/raw-Argo cache key without namespace; its published validation used source review and fake-client regression tests, not a live multi-tenant transcript. [vLLM, CVE-2026-105752](https://github.com/vllm-project/vllm/security/advisories/GHSA-935w-9g4m-p28p) carries `cache_salt` on the first turn but drops it on a Harmony tool continuation, leaving a narrow cached-token membership oracle. [Jenkins, CVE-2026-92133](https://www.jenkins.io/security/advisory/2026-09-16/) describes a GitLab client cache keyed by credential ID without its folder resolution scope.

**Derived target check:** list every field that defines an identity or tenant boundary, then compare it at cache write, key formation, lookup, hit handling, and continuation. Run both call orders under two owned scopes with disjoint markers. A cache hit, token count, reused client, output bytes, and credential-backed action are different proof levels. The next feature must consume the observed output under broader authority before a low oracle or metadata read can be promoted.

### 5. Check the phase and channel that enforces a decision

[EvoScientist, CVE-2026-77930](https://github.com/EvoScientist/EvoScientist/issues/387) distinguishes main-agent approval from delegated synchronous and asynchronous tool execution. [Jenkins, CVE-2026-92125](https://www.jenkins.io/security/advisory/2026-09-16/) describes an AST transformation occurring during compilation before the script sandbox applies. [AnythingLLM, CVE-2026-55611](https://github.com/Mintplex-Labs/anything-llm/security/advisories/GHSA-r872-gr59-vf5w) shows an ownership-checked read failing while unscoped `finally` cleanup deletes the protected file. The last record has a structured CVSS 0.0 in the pinned CVE data despite the documented state change.

**Derived target check:** draw a timeline from input to validation, preparation, execution, cleanup, and background continuation. At each phase, name the actor and the decision channel the final executor actually honors. Test a harmless pre-decision side effect and inspect lasting state after a denial. No prompt, error, or claimed shell call proves execution; an independently checked marker or state change does. A correctly enforced gate at every path and phase closes the hypothesis.

### 6. Track secret-bearing data to the final destination

[Onyx, CVE-2026-71424](https://github.com/onyx-dot-app/onyx/security/advisories/GHSA-q62f-rv3h-f822) describes a per-user MCP OAuth token copied into shared configuration and later listed to another user. [rclone, CVE-2026-88013](https://github.com/rclone/rclone/security/advisories/GHSA-486v-q2wf-fp2r) documents a synthetic header configured for one HTTP remote arriving at another listener after a redirect. The rclone first-party text and the published score disagree; retain both when reviewing that case.

**Derived target check:** use a synthetic secret-shaped marker and trace its intended owner, storage row, serializer, redirect, or final origin. Prove exactly which owned principal or endpoint receives it. A filename or outgoing request is not a bearer leak; a marker arriving is evidence of data movement, while account use is a separate edge. Stop if real third-party credentials appear and follow the live brief's early-report rule.

### 7. Put limits before expensive interpretation

[Gitea, CVE-2026-117677](https://github.com/go-gitea/gitea/security/advisories/GHSA-r6mh-qg79-rqj2) describes Helm archive decompression and tar traversal before a package-size quota based on compressed bytes. Its pinned CVE record has no structured CVSS 3/4 score; the project advisory calls the issue Moderate. This is a phase/order failure, with a registered package-writer prerequisite, rather than proof that every archive endpoint is vulnerable.

**Derived target check:** review code or a local fixture to identify the earliest allocation, decompression, or parse step and the first effective bound. Test bounded inputs locally and compare compressed with interpreted work. Shared-service load or resource-exhaustion tests require explicit permission under the program brief. A limit enforced before expansion closes this path.

### 8. Follow a credential through a transfer of ownership

[Docker Hub, CVE-2026-105445](https://www.docker.com/blog/docker-hub-security-advisory-cve-2026-105445/) reassigned an attacker's still-known personal access token to a nominated new owner during account-to-organization conversion. The token kept its secret and registry capabilities; the vendor says it did **not** grant web-interface access or password changes. This is a transition bug: the credential was valid before and after, but its principal changed without consent or rotation.

**Derived target check:** on two controlled accounts, enumerate credentials and delegated grants before and after a merge, ownership transfer, project conversion, or organization move. Check whether a previously held synthetic credential still works, which principal it now names, and which exact capabilities it has. A visible ownership label alone is insufficient. Rotation, revocation, or a consent-bound reissue falsifies this path.

### 9. Compare a decision's side channel with the status the host honors

[OpenVPN OAuth plugin, CVE-2026-41070](https://github.com/jkroepke/openvpn-auth-oauth2/security/advisories/GHSA-246w-jgmq-88fg) wrote a deny to an authentication-control file yet returned a success code. OpenVPN consulted that file only for a deferred response, so experimental plugin-mode deployments admitted some clients. The default management-interface mode was unaffected. This differs from an absent check: the deny existed, but the receiving host did not use that channel.

**Derived target check:** for an in-scope callback, plugin, job, or approval adapter, identify every returned status, control file, event, and continuation. Verify which one the final executor consumes on each branch. Use a harmless denied action and inspect the host's actual resulting state. A log saying “denied” is not enough; a host that honors the denial is the falsifier.

### 10. Distinguish cached information from cached proof of authority

[Apache CXF, CVE-2026-97468](https://cxf.apache.org/security-advisories.data/CVE-2026-97468.txt?api=v2&modificationDate=1791535537000&version=1) treated a validated-token cache hit under a 32-bit non-cryptographic hash as successful authentication, allowing a colliding presented token to inherit the cached decision. [JSON API Auth, CVE-2026-97637](https://www.wordfence.com/threat-intel/vulnerabilities/wordpress-plugins/json-api-auth/json-api-auth-312-unauthenticated-authentication-bypass-via-cached-generate-auth-cookie-response) exposed a live login cookie through its required parent plugin's response cache, whose key ignored method and POST body. These are different cache failures: one reuses an authorization decision, the other redistributes an authority-bearing output.

**Derived target check:** mark which cache entries contain decisions, credentials, or ordinary content. Record every input that determined the entry and compare it with the key and hit behavior. Use separate owned identities and synthetic credentials; prove either a forbidden authenticated action or exact credential bytes reaching the wrong identity. A collision-resistant full-context key and no-store handling for bearer responses close the corresponding hypotheses.

### 11. Revalidate saved paths and ownership at execution

[Beta9, CVE-2026-120308](https://github.com/beam-cloud/beta9/pull/1897) hardened tenant-supplied volume IDs, mount paths, workspace ownership, and persisted stubs at the point workers launch. A syntactically accepted saved configuration is only an entry point: the high-impact operation occurs later under a worker with broader file access.

**Derived target check:** for a target with saved build, mount, import, or agent configuration, compare validation at creation with canonical path resolution and ownership lookup at the later execution point. Use a disposable mount or file marker, not unrelated host data. Demonstrate an actual outside-root read or write before claiming isolation loss. A scoped root plus rechecked object ownership at execution falsifies the transfer.

### 12. Compare intermediary and backend message boundaries

[Pingora, CVE-2026-2835](https://github.com/cloudflare/pingora/security/advisories/GHSA-hj7x-879w-vrp7) describes disagreement over HTTP/1.0 body framing and `Transfer-Encoding` interpretation in certain standalone proxy/backend deployments. The vendor says Cloudflare's CDN ingress was unaffected. A parser disagreement matters only when downstream ACL, cache, or reused-connection behavior crosses a real security boundary.

**Derived target check:** first confirm the exact in-scope architecture and permitted test conditions. Compare how each hop frames a harmless request and independently observe which principal or path the backend served. Do not infer a cross-user result from an ambiguous response alone. A rejecting or consistently normalizing intermediary, closed downstream connection, or backend that cannot accept the relevant protocol form closes this path.

### 13. Trace untrusted metadata into a privileged downstream producer

[Apache Camel, CVE-2026-33453](https://camel.apache.org/security/CVE-2026-33453.html) documents a CoAP consumer copying URI query parameters into internal `Camel*` headers. A route forwarding that exchange to a header-sensitive producer such as `camel-exec` could then let those headers override configured behavior. Apache rates the issue High; a structured CISA ADP metric is critical. The route composition is essential: a CoAP listener alone does not establish command execution.

**Derived target check:** for a permitted integration, trace each externally writable metadata field into a downstream component that gives that field special meaning. Establish a safe configured action, then use a synthetic value to see whether untrusted metadata changes its actual behavior. Record the receiver, its effective principal, and an independent effect. Filtering reserved metadata at ingress or a route that never reaches a sensitive producer falsifies the high-impact edge.

### 14. Compare distributed artifact with reviewed source

[XZ, CVE-2024-3094](https://tukaani.org/xz/) distinguishes malicious 5.6.0/5.6.1 release tarballs from git source builds. The failure mechanism is a **provenance mismatch**; the downstream impact depends on how the artifact is built and integrated. **Derived target check:** on an authorized local installation, hash the exact installed package and source revision, compare generated and bundled inputs, and identify executable material that the reviewed source or reproducible build cannot explain. A mismatch is a lead until the injected behavior and reachable effect are shown. A verified matching build falsifies this route.

### 15. Change representation between validation and execution

[PHP-CGI, CVE-2024-4577](https://github.com/php/php-src/security/advisories/GHSA-3qgc-jrrr-25jv) documents a Windows best-fit code-page conversion that let a CGI argument be interpreted differently at the privileged consumer. The affected mode and code page are prerequisites, not general properties of PHP. **Derived target check:** list every decoder or normalizer between an untrusted input and a privileged operation. Hold the logical input constant while changing one representation; compare the value the guard accepts with the value the consumer executes or stores. Falsify with identical canonical interpretation and a denied protected effect. This complements move 3: specifically seek environment-dependent transforms.

### 16. Separate control-plane reachability from its authority

[ingress-nginx, CVE-2025-1974](https://kubernetes.io/blog/2025/03/24/ingress-nginx-cve-2025-1974/) combines a reachable admission controller with attacker-influenced configuration and a controller that has broad cluster access. **Derived target check:** map caller reachability, accepted input, and privileged worker action as three edges. Use a synthetic configuration marker and prove an independent protected effect. An open port or successful parse alone closes neither the authorization nor impact question; any absent edge falsifies the chain.

### 17. Treat internal route markers as untrusted at the edge

[Next.js, CVE-2025-29927](https://github.com/vercel/next.js/security/advisories/GHSA-f82v-jwr5-mffw) describes a middleware authorization bypass via an internal subrequest header in affected deployments; Vercel-hosted deployments were automatically protected. **Derived target check:** compare an external request with and without a purported internal marker, then inspect whether the protected guard ran and whether the downstream action has its own authorization. Test the actual deployment topology. Edge stripping or authenticated internal provenance falsifies the marker spoof; a denied downstream action caps the impact.

## Promote only a proved handoff

For a lower-impact result, write: `attacker-produced artifact → receiving feature → effective principal → forbidden operation → independent observation`. Mark any owner key, manual publication, fresh privileged approval, or unavailable deployment as setup or a stopping condition. The critical predecessor suggests **where to look**, while the target's controls and deepest observed effect determine what happened. A denied edge leaves the lower result at its own verified level.
