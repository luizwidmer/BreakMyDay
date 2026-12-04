# Sweep ledger and completion rule

Keep the master CVE index intact. A work queue may prioritize a cohort, but it must retain its denominator, every unreviewed ID, and the query that produced it. Count unique CVE IDs and review states separately from keyword or CWE hits. A record can belong to several mechanism cohorts. Keep the 2024–2026 **ID-year** inventory and any **calendar-publication-year** inventory distinct.

## Coverage row

`snapshot_commit | ID_year_or_calendar_publication_scope | cohort_query | unique_ID_count | record_only_count | first_party_checked_count | playbook_admitted_count | deferred_count_and_reason | next_unreviewed_position | last_reviewed_UTC`

Rotate the queue across the three ID years and critical, high, medium, low, numeric-zero, and unknown score bins, then cross them with machine-tagged and untagged descriptions, CNA and ADP disagreement, rare product/CWE strata, lexical singletons, mixed-severity clusters, and new/changed snapshot rows. The intersections overlap, so report their denominators and the **unique-ID** total separately. Do not let a familiar vendor or a persuasive title consume the whole queue. A scored critical record with no first-party mechanism stays `record_only`; a numeric-zero record with a documented forbidden effect may be admitted after source review. The queue can be bounded for a day without becoming a permanent shortlist.

## Source case row

`snapshot_commit | CVE_ID | CVE_state | CNA_score/version | ADP_score/version | score_bin_any_source | source_advisory | exact_ID_verified | affected_configuration | source_actor_and_permission | controlled_value | guard_then_consumer | source_proven_effect | source_negative_control | mechanism_label_machine | mechanism_verified | method_family_key | selection_reason_or_deferral | source_method_status | review_status`

Use `source_method_status` values `source_described`, `fix_reconstructed`, `analogy_only`. Use `review_status` values `record_only`, `first_party_checked`, or `independently_reproduced`. Do not rewrite all provider scores into one unqualified maximum. If a single retrieval bin is needed, note its rule and retain the component scores.

## Target sweep row

`program_and_scope_revision | target_build_and_mode | source_case_IDs | direction | target_feature | source_to_target_prerequisite_match | attacker_initial_role | protected_owner_role | invariant | positive_control | negative_control | exact_marker_or_state | observed_primitive | attacker_produced_artifact | proposed_receiving_feature | receiving_prerequisite | handoff_object | authority_at_each_step | privileged_setup_or_fresh_approval_required | independent_observation | edge_status | falsifier | deepest_verified_effect | tentative_program_priority | prior_art_check | next_step_or_stop | cleanup`

`direction` is `critical_to_low` or `low_to_critical`. `edge_status` is `confirmed`, `denied`, `blocked`, `irrelevant`, or `untested`. Keep one row per proposed edge when a chain forks. A researcher-supplied owner credential, manually published object, or fresh privileged approval is setup, not an attacker-achievable edge; mark it in `privileged_setup_or_fresh_approval_required` and do not promote the chain through it. Record a denial even when the source CVE was critical. Promote a target's claimed severity only when the new edge succeeds with an independently checked forbidden value or lasting effect. The prior lower finding remains valid or invalid on its own evidence; do not silently overwrite its history.

## Daily pass

1. Refresh the source snapshot or diff it against the pinned commit. Record new, changed, rejected, and unscored records without resetting prior review work. Continue the saved position in each severity and blind-spot cohort; log denominators and deferrals. A lexical match or score is a reading cue, not a method admitted to a playbook.
2. For the selected live target, take one source-verified critical invariant and look for its narrowest reachable analogue. Then take each **confirmed** lower-impact primitive and test the first plausible authority-bearing handoff. If the source's role, build, route, or feature has no counterpart, record `irrelevant`; if the next feature rejects the attacker-produced artifact, record `denied`. Neither is a speculative chain.
3. Revisit closed rows only if the product build, scope, source evidence, or discovered handoff materially changes. Carry a duplicate/root-cause key so variants do not become duplicate submissions.

Completion for a target lane means every identified relevant seam is marked tested, denied, blocked, or irrelevant, with reasons. It does **not** mean all 170,473 published 2024–2026-ID records in the November 11 snapshot have been manually read. Keep the unreviewed count visible and continue cohort review over time.
