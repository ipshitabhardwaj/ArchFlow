# 002 • Serial service chain first — accepted

A single source, serial stages and one sink give a verifiable conservation law and isolate queue behavior. General DAG routing without join, cancellation and retry policies would leave outcomes ambiguous. Reject branching, merging and cycles in v1. Introduce new semantics under a new version with explicit child accounting.

Use continuous virtual milliseconds and stable insertion order. Rounding to integer ticks would create artificial ties. Floating point and transcendental functions limit exact replay across runtime builds, so record runtime identity. Separate arrival and service streams to preserve comparable offered traffic when capacity changes.
