# Execution boundary

External JSON → bounded decoder → structural schema → topology and budget checks → immutable manifest → headless engine → observations and aggregate results.

The contracts package owns wire shapes, cross-field checks and event types. Public entry points are exported from its root. Generated JSON Schema files support tools outside TypeScript. They check structure only. Use the parser for executable input.

The [simulation engine](engine.md) owns scheduling, random streams, queues and metrics. It powers the current benchmark runner and headless demonstration. Future workers and CLI tools must use the same parser and kernel. Editor coordinates, presence and unsaved changes stay outside the snapshot. Never merge collaboration changes into a running experiment.

## Initial trust boundary

Assume imported documents may contain unsupported behavior, malicious IDs, huge arrays, deep nesting or resource-intensive traffic. Limit bytes before decoding at transport boundaries. Validate JSON, versions, finite ranges, graph structure and quotas before use. Use Map for user IDs. Validate again inside the eventual worker. No expressions, executable plugins, external references or credentials belong in a model. Budget checks cannot substitute for runtime counters. No network services or authentication are implemented here.
