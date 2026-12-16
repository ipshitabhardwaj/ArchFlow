# Module Worker protocol v1

See apps/web/src/protocol.ts, simulation.worker.ts and useRun.ts. One Worker owns a Simulation. Commands carry v=1, session UUID, monotonically increasing positive id per direction and kind. init carries manifest JSON, limit and offset in virtual ms. pace supplies a target wall delay in ms. Session and sequence checks discard stale messages. The hook also rejects callbacks from replaced Worker instances. Invalid envelopes, startup errors, message decode failures and command acknowledgement timeouts (15 s) fail the session. Reset clears the session. No simulation fallback runs on the UI thread.

| Command                  | Response and action                                                     |
| ------------------------ | ----------------------------------------------------------------------- |
| init                     | Parse again, initialize, ready                                          |
| run or resume            | resumed then progress until a stop                                      |
| pause                    | paused with result and traces                                           |
| step                     | stepped with paused state after one scheduled event, or terminal packet |
| cancel                   | cancelled with retained stock                                           |
| inspect, summary, traces | progress, summary or traces on demand                                   |
| reset, dispose           | ready after deterministic reset, or close                               |
| Any execution stop       | completed, limited, invalid or cancelled with reason, result and traces |
| Exception                | error envelope with diagnostic                                          |

The UI goes from idle through validating and initializing to ready. It sends the requested run or step on ready. Running and paused lock semantic changes. After a terminal packet the hook releases the Worker. A UI reset terminates the Worker and clears progress, even during initialization. Reruns allocate fresh sessions. Refresh restores just the draft.

Fast mode processes up to eight batches of 512 per turn, sampling counters and observations of the last scheduled pop per batch. Visual mode and step use one pop. Timers yield to the Worker event loop after each turn. Progress is published at most once per 65 ms, subject to scheduling delays. Control and terminal messages bypass throttling. The Worker retains up to 64 recent observations and 128 sample points between sends. The UI keeps 240 observations and thins series above 360 points by retaining alternate samples and the endpoint. Fast mode can omit entire request paths.

Full exact summaries and first-N traces transfer at pause, step, termination or explicit request. Repeated late steps can still be expensive due to exact sorting and trace cloning. Batch processing time measures elapsed performance-clock time in advance(), including sampling. Session wall time includes worker startup, pauses and pacing through the received packet. Neither affects the virtual clock or fingerprint.
