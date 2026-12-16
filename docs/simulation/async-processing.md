# Background jobs

A queue owns one dedicated consumer pool. The job link has zero delay. A publication reserves a worker or a FIFO waiting place before returning immediate client-side success. A full queue rejects synchronously. Queue capacity excludes active slots. The worker gauge owns both active and waiting jobs. Processing duration is sampled on every start. Completed service releases capacity and dispatches an older waiter before considering another delivery.

A successful job acknowledges once. Failure immediately re-enters the same pool up to retries additional deliveries. Exhaustion or failed readmission dead-letters the job. Delivery operations share the queue call as parent. A publication is independent of the subsequent logical outcome. Repeating an attempt can publish duplicate side effects. This model has no transaction, durable broker, consumer crash or exactly-once guarantee.

At any stop, published = accepted + refused and accepted = acked + dead + outstanding. Client latency ends at the logical reply. Mean job latency covers publication through acknowledgement across waits and redeliveries. See finite-burst, dead-letter, FIFO and 400 reference dispatch schedules.
