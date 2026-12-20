# Event semantics and ordering

The minimum of the control cursor and the existing binary heap determines the next virtual time. No wall clock affects simulated state. All actions are strictly before duration. At equal times process the following in order.

1. Close any observation intervals ending here using the pre-transition state. This consumes no event budget.
2. Process restores, then restart entries, then activations. Break ties within each class by ASCII fault ID. Each transition can synchronously release or start work. Adjacent faults on one resource therefore permit a recovery pump before the new activation.
3. Sample health. Changes at this instant are visible to the probes.
4. Commit pending scaling, then evaluate scaling using current FIFO state.
5. Execute ordinary events in original insertion order, including breaker timers, deadline, timeout, service completion, deliveries and arrivals. A deadline scheduled first still wins a tied completion. Restoration does not cancel an existing timeout. An interrupt wins a tied worker completion. Finishing service survives a simultaneous outage.

A single cursor reserves one pending place whenever a future control lies before the horizon. The fixed contract holds the bounded schedule. Each executed controller action consumes one processed event. A probe tick covers every backend. A recovery pump checks pending room before dequeuing each waiter. Interrupted old completion events stay bounded by the heap and are ignored on release. Stopping mid-timestamp can expose partial state. There is no draining after cancellation, resource exhaustion or horizon.

Fault loss and external errors use deterministic streams keyed by seed, chaos and unique fault ID. Stream collisions are rejected. Workload, routing, failure, service and jitter streams retain their established roles. A different topology or policy can change how many internal draws are consumed. Display sampling cannot enqueue a model action.
