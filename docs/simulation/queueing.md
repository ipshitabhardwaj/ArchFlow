# Queueing model

Each app worker and SQL connection is an independent slot. A service start consumes a slot for one fixed duration or one exponential sample with arithmetic mean meanMs. Configured bounds apply to the mean, not the tail. The waiting limit excludes all active slots. Zero waiting means immediate rejection when all slots are busy. A queue rejection terminates the root. A release forwards the served root along one edge without holding a slot during transit, then serves the oldest waiting visit at the same instant.

Arrivals are either periodic from time zero or an exponential renewal stream with no forced first arrival. Service times are drawn at starts. Delays are one-way, deterministic and unqueued. See [tie and timing rules](semantics.md).

For Poisson arrivals and independent exponential service at one infinite-buffer station with λ < cμ, steady-state birth-death weights are proportional to (λ/μ)^k/k! up to c and geometric with ratio ρ thereafter. Erlang C is the normalized mass from c onward. Mean waiting seconds are C/(cμ − λ), mean residence adds 1/μ. Multiply durations in seconds by λ to obtain Lq and L. For c = 1, C = ρ and mean residence is 1/(μ − λ).

The engine uses finite queues. Zero observed drops and queue maxima far below the limit support the infinite-buffer approximation for the [tested cells](validation.md). Rejections, finite windows, transient loads and chained stations require their own analysis. Arrival counts per unit time and exit counts can differ at the window boundaries. Do not use offered traffic in place of measured exits for finite-window Little checks.
