# Working in ArchFlow

## Designing a resilience study

1. Open **Experiments** from Distributed studio. Confirm the architecture and seed list. Use **Scaled pool** for an example with two explicit app backends.
2. Enable **Fault injection** and choose **Add fault**. Set an ID, target, incident type, start and duration in virtual ms. Outages also accept restart delay. For a worker select finish or interrupt. For cache outage select cold or fallback. For connections use the source:port:destination label. Add additional faults on distinct resources or nonoverlapping intervals. Fix validation messages before starting.
3. On a balanced graph, enable **Health checks**. Configure interval and consecutive failure and pass counts. For an app or worker enable **Autoscaling**, select one pool, enter the instance range, step, waiting queue thresholds, cooldown and lifecycle delays. A pool instance contributes the node's configured slots. Cost is your assumption per instance-second.
4. Configure service bin width, consecutive bins, minimum exit success and successful throughput. These govern timeline recovery. The existing whole-run objectives are evaluated separately. Run the experiment.
5. Select **Resilience**. Inspect the first seed by clicking transition markers or throughput bars. Previous and Next move one measured interval. Compare right-edge busy slots, waiting work, routing totals, breaker states and pending or draining instances. An unavailable component can still be routed before detection.
6. Select **Duplicate & edit** to vary a policy. Choose both runs in baseline-first order and open Comparison. Review valid replication counts, paired intervals, lost traffic and unfinished jobs. Use JSON for the complete retained evidence or HTML and CSV for reports. Save configuration and Replay preserve the schedule.
7. For ready-made comparisons choose a resilience option under **Reproducible suites** and press **Run suite**. Inspect the selected baseline first. Check [interpretation limits](../chaos/limitations.md) before drawing conclusions.

## Experiments and comparison

1. Finish editing and check the draft saved. Choose **Experiments** in either studio. This reads the last saved model. A missing or invalid draft raises an alert. Check Architecture before launching. Select a built-in example if needed.
2. Enter a project name and an experiment name. Configure distinct comma-separated seeds and the requested observation interval. Expand service objectives to set the minimum success fraction and any additional thresholds. Run the experiment. Stopped snapshots appear in local History. Use the saved project selector to switch histories.
3. Choose a name to inspect its seed table, fingerprint, components and bottleneck evidence. Choose **Duplicate & edit** and add a parameter with a single changed value for a variant. **Replay** reruns the immutable original. A Test button compares a measured candidate against its source. Clear selection and select history checkboxes in baseline-first order to build another comparison.
4. For capacity choose Direct reads, add a rate sweep and run it. Open **Capacity planning**. For a turnkey stochastic comparison choose **Traffic envelope** under Reproducible suites. Suites use their own preset inputs. Cancel all stops outstanding work across projects. Stop affects one point. Wait for the unsaved indicator to clear before navigating away.
5. Run **Commerce**, then open **Comparison**. Minimize modeled cost and maximize success throughput. Inspect objective failures separately. **Observability** and **Trace explorer** read the first selected run and its first seed. Filter retained roots by outcome or slow threshold. Missing evidence can reflect truncation.
6. Save configuration exports the first selected snapshot. Import it to prepare a fresh run. The JSON, CSV and HTML buttons export all selected trials. Open the HTML in a browser to print. A trash button permanently removes a stopped record after confirmation. Corrupt records have a separate removal action. Browser storage and reports may contain architecture details.

## Serial studio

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
