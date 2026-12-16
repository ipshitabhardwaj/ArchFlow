# Working in ArchFlow

1. Follow the [setup](../../README.md). Start with **Standard workload**. Press **Run simulation** and open **Overview**, **Components** and **Diagnostics**. Results appear after real execution.
2. Open **Database overload** and run. Select SQL, change Connection pool to 8 and press Enter. The earlier result stays labeled until you run again. Compare throughput, loss, backlog and latency together. **Expanded SQL pool** reproduces the edit. **Application bottleneck** constrains compute and **Balanced pipeline** adds a second compute stage.
3. Use **New project** for a blank draft. Click or drag one traffic source and one or more app or SQL stations. Connect each right port to the next left port or use **Connect to** in the inspector. Select a line to set one-way delay. Delete an edge before changing its endpoints. Only a single directed chain can run. Select a warning to locate a missing input.
4. Set constant or Poisson traffic, rate, seed, total duration and warm-up under Workload. Click the background for trace and runtime ceilings in the inspector. Queues exclude active slots. Service durations are fixed or exponential means in ms. Invalid single-field edits revert on blur. Cross-field errors block execution.
5. Select a visual pace or step from idle. Pause to change speed or step one scheduled event. Review Events for sampled observations. Cancel retains incomplete diagnostics. Reset discards the session. Refresh also ends execution. Recover from a Worker error with Reset and a valid local project.
6. Open Traces after pausing or finishing. Filter by exact retained request ID or outcome. Click an interval to locate its destination or station. Bars show network, waiting and service time. An open interval extends to inspection time. Default retention is the first 32 arrivals at or after warm-up, configurable from zero to 256 and optionally from startup. This targeted sample can miss late congestion and rare drops.
7. Rename the project in the top bar. Use the folder for saved projects. Export the editor project to preserve layout and trace options, a validated manifest for headless execution or a completed result for analysis. Keep backups when changing browsers, ports or machines. Results and drafts have separate formats.

## Reading the numbers

Full-run counts include warm-up and roots still in flight at the horizon. Rates and latency use the observation window. Two warm-up drops can coexist with a measured drop rate of zero. Throughput counts successful exits per second, offered rate counts arrivals per second. Drop and error fractions use terminal exits. Successful latency includes the whole lifetime of each measured success, including time before warm-up. Censored roots never supply latency samples. A dash means unavailable. Exact percentiles refresh at pause, step or finish.

Components distinguishes current slots and queue from time-weighted utilization and mean depth. P(wait) divides queued admissions by admissions. Waiting durations use starts and service durations use completions. See [metric definitions](../simulation/metrics.md). The chart connects sampled cumulative counts on a virtual seconds axis. Its warm-up marker appears once reached. Fast runs may publish few points. Diagnostics separates virtual ms, elapsed wall ms and time spent advancing the engine.

## Shortcuts

Use F to fit, Space and drag to pan, Shift and click for multi-selection, Enter on a focused node to inspect, arrows to move, Escape to clear and Delete to remove. Ctrl+D duplicates a service. Ctrl+Z undoes, Ctrl+Shift+Z redoes and Ctrl+Enter runs, pauses or resumes. Command also works as the modifier. Form fields keep their editing shortcuts.
