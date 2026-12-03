Reviewer commit `aa7ad30bb8e4e62e2da44807b68576ab32dca11d`

PR #1 · 56b239b6ecdc9ea8b218d851a4c2ae0424fe642d · findings

# AetherReview

Analyzed 2 of 2 selected JS/TS file\(s\). 0 changed file\(s\) outside the JS/TS new-side scope, including deletions.

Selected 2 file\(s\) · JS/TS 2 · analysis static · 523 ms · deterministic gate eligible
Repository Nikhil1869/Fixit · base cebdc49abae938d60b0168d97787658ecd249c01
Forge working-tree context: off

## Comparison uses an invalid typeof result

invalid-typeof-comparison · aetherreview/typescript · warning · bug · aetherreview-acceptance/defect.ts:2 · confidence 1

The typeof operator returns a string naming a JavaScript type. This operand cannot match any such result.

Evidence —   return typeof value === "text";
