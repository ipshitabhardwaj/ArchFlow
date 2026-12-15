# Phase 1.5 audit protocol

Frozen baseline, main without commits, 60 untracked files, archive SHA-256 b131539fa7ecaa8eb65a3ac8a78b46c4ad50658a09dd5086447df60e2a39823d. See baseline.tar for original files and measurements. Original results.json, comparison.md, quota-stop.json and replicates.json remain in place. New results go to docs/audits/data.

## Tandem tests specified before evaluation

Poisson λ=60/s, three independent exponential single servers. Rates per second [80,120,120], [120,80,120], [120,120,80], [100,100,100]. No transit delay. Empty initialization. Each cell uses seeds 101–110, 300 seconds warm-up then 1800 seconds measurement. Capacity 100000 waiting per station, 100000 global live roots, 2 million events. Require horizon and zero drops on every run. Report maximum observed depth and sample standard error of the ten replicate means. No post-selection.

For the infinite-buffer open tandem each visit rate equals λ. Expect utilization λ/μ, mean waiting seconds λ/(μ(μ−λ)), population λ/(μ−λ), throughput λ and residence seconds Σ 1/(μ−λ). Compare the finite simulation only when blocking is absent. Require absolute error ≤0.01 utilization and relative error ≤5% waiting, population and residence, ≤1% throughput. These regression limits use the Phase 1 scale and allow finite-window variation. With roughly 1.08 million expected arrivals per cell, 1% throughput allows about ten Poisson standard errors. Correlated waits have larger variability. No inference for overload, genuine finite-buffer losses or arbitrary non-exponential service.

## Differential and worker gates

Use at least 1000 integer-time fixed chains. Require exact discrete outcomes and timestamps. Compare integrals to within 1e-10 absolute. For browsers require matching counts, state and event sequence identifiers, then check numeric fields with tolerance 1e-9 × max(1, magnitude) if hashes differ. Keep pause, resume, cancel and heartbeat evidence separate from deterministic output.
