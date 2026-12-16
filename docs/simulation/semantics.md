# Serial v1 simulation specification

Phase 1 introduced this model in 0.1.0. The [reliability audit](../audits/phase-1-reliability.md) covers 0.1.1. See [execution clarifications](../adr/003-kernel.md) for stops and accounting. Scheduled event ordering, populations and distributions remain serial-v1. A partial-window rate too large for a finite binary64 result is explicitly null.

## Snapshot and clock

Parse once into a frozen Snapshot. Archive the entire snapshot and ReplayIdentity (engine version, immutable build identifier, runtime version, OS and CPU architecture). Compare normalized parsed values, preserving array order. Require equal identity for bitwise replay. Never consult wall time, locale or global randomness for model decisions.

Virtual time is finite binary64 milliseconds from zero. Use a min-heap ordered lexicographically by (atMs, sequence). Assign consecutive sequence numbers from zero on insertion. Equal times follow insertion order even for a release competing with delivery. Reject nonfinite times, backwards scheduling and positive durations that round away. Pop only events strictly before durationMs. No drain. Advance integrals to durationMs on normal stop.

## Randomness and arrivals

Use independent 32-bit Mulberry32 streams per source and service node. Initialize with FNV-1a over UTF-8 of decimal seed, slash, role (arrival or service), slash, node ID. Start at 2166136261, xor each byte then multiply by 16777619 modulo 2^32. Detect and reject stream seed collisions before running. This is a simulation PRNG, unsuitable for secrets.

For each draw add 0x6d2b79f5 to stream state modulo 2^32. With unsigned shifts and low 32-bit multiplication, set t to the new state, then:

```js
t = Math.imul(t ^ (t >>> 15), t | 1);
t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
const u = (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
```

The inverse exponential draw is -meanMs × log1p(-u). Arrival mean spacing is 1000 / ratePerSecond. Poisson traffic begins after one exponential interval and accumulates independent intervals. Constant arrival k starts at k × spacing for zero-based k. Fixed timings consume no draws. Schedule one pending arrival at a time. Request IDs start at 1 in arrival order.

## Atomic steps

Each pop counts once against maxEvents. Observations are side effects with the popped sequence and zero-based ordinal within that pop. They do not schedule themselves. Adjacent events with equal times may occupy separate steps.

1. Arrival emits arrived, increments generated and in-flight, schedules the next arrival first, then routes. Routing emits routed and schedules delivery at now plus the outgoing one-way delay. In-transit work remains in-flight.
2. Delivery emits delivered. If a slot is free, start immediately. Otherwise append FIFO and emit queued with post-enqueue waiting depth. If the waiting room is full, emit rejected and terminate as dropped. No blocking upstream, retry, implicit loss or response transit.
3. Start acquires one worker or connection, emits started with time since delivery, samples service once and schedules serviceCompleted. A service slot covers local processing only.
4. Completion releases the slot and emits served with elapsed processing time. Route downstream or emit completed at the sink. Then start the oldest waiter, if any, at the same clock value. Terminal outcomes decrement in-flight exactly once. Client service time is zero. SQL represents a pool of identical independent servers without locks, query plans or replication.

No fan-out, fan-in, asynchronous children, component faults or timeouts in v1. Later support needs new contracts. Never interpret unknown fields as defaults.

## Stops and invariants

At each event boundary honor cancellation, then horizon if no eligible event remains, then maxEvents, then maxInFlight if the next pop is an arrival at capacity. On a quota stop leave that event pending and mark results incomplete. Never count a quota stop as a rejection. Pause between pops, resume with unchanged heap and streams, step exactly one eligible event and reset by constructing fresh state. Incomplete runs are diagnostic only. Keep observations bounded by streaming or dropping log samples independently of exact counters.

At every boundary generated = completed + dropped + in-flight. The latter equals transit + waiting + active across stages. Pending future arrivals do not count. Active slots stay between zero and capacity, and waiting depth between zero and queueCapacity.

## Observation window

Let W = [warmupMs, durationMs), T its length in ms. Preserve queues and streams through warm-up.

- Count offered arrivals and successful exits by their respective timestamps in W. Divide each by T/1000 for offered requests/s and throughput. Report boundary stock separately. Initial stock + arrivals = completions + drops + final stock.
- Drop fraction is rejections / (rejections + successful exits) in W. This is an exit fraction. Unfinished requests are censored. Do not infer production availability.
- For successes exiting in W include full latency from arrival, including pre-window time. Report arithmetic mean, maximum and nearest-rank p50, p95, p99 in ms (one-based ceiling of p × count). Use exact observations with an explicit sample memory budget or label approximation and publish its error. Never substitute zero for undefined statistics.
- Queue wait is the mean wait of all starts in W including immediate starts. Service duration uses served events in W. Clip occupancy intervals to W. Divide integrated waiting count by T for mean depth and integrated busy slots by capacity × T for utilization. Include the final interval before the horizon.

## Phase 1 analytical gate

Use client → single stage, zero delay, Poisson λ = 70/s, exponential μ = 100/s per slot, c = 1 and 2, waiting capacity 100000. Use seeds 1 through 10, 300 s warm-up and 3600 s observation per seed, 2 million events and 100000 in flight per run. Require no drops or quota stops. The finite queue is an approximation to an infinite buffer.

For a = λ/μ and ρ = a/c < 1, let B = a^c / (c! × (1 − ρ)). Erlang C waiting probability is B divided by B plus the sum of a^k/k! for k from 0 through c−1, with the entire denominator grouped. Expected mean residence in seconds is 1/μ + P(wait)/(cμ − λ). For c = 1 this reduces to 1/(μ − λ).

Require across-seed mean residence within 5% relative error, utilization within 0.01 absolute of ρ, and mean population within 3% of measured throughput × mean residence in seconds (Little's Law). Publish individual results, mean and standard error. These are regression tolerances, not confidence guarantees. They do not apply to unstable, transient, blocking, multi-stage or non-exponential scenarios.

## Distributed-v2 supplement

See [calls and workload](component-models.md), [routing](routing.md), [cache](cache.md), [queues](async-processing.md) and [resilience](resilience.md). Scheduler order remains timestamp then insertion sequence. V2 generates the first constant arrival at segment start. Dispatch, completions, timers and retries are heap actions. Immediate returns happen within an action in deterministic callback order. Stream seeds hash seed/node ID/role and reject collisions. Roles separate arrival, class, key, duration, route, jitter and failure. The same node consumes draws in visit order. Refactoring a graph can change that order.

At horizon exclude exact-boundary events and retain outstanding work. Cancellation freezes before further dispatch. Worker disposal releases state. A budget stop freezes the partial dispatch, including work already created without a future event when a scheduling budget is exhausted. Partial snapshots are diagnostic and cannot resume. A root may settle while downstream operations, jobs or unneeded children remain. No inference of idle capacity from a zero live-root count.

Trace records retain the first limits.traces observations including warm-up, in insertion order with virtual at, root, attempt, op, parent, key, node and event text. Zero denotes root-level control outside an operation. Each queue delivery has its own op. Background publication identity is the queue op. The explorer filters a root and shows up to 250 matching rows at once. Traces can cut through a call or miss late behavior.
