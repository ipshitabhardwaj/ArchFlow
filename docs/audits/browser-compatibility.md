# Browser compatibility

[Harness](../../scripts/browser-audit.mjs) and [worker](../../tests/worker/fixture.mjs) run after compilation with Playwright Core 1.58.2 and esbuild 0.27.3. Run `node scripts/browser-audit.mjs` on Windows with installed Chrome and Edge. The harness also detects installed Playwright-managed engines. No Firefox or WebKit executable was available through Playwright here. No production UI or server participates.

The engine and contracts use ESM package exports and target ES2022. The runtime graph contains no Node filesystem, crypto, process, Buffer or network dependencies. TextEncoder is used for UTF-8 size checking. Host-side crypto, files and the Playwright driver remain outside the bundle. esbuild resolves the compiled workspace JS and Zod into a classic Worker script. A first attempt to start a module Blob worker on an empty page failed with an uninformative error. The passing path uses a self-contained classic Blob worker. Deployed module loading, origin and CSP policies remain unverified.

The browser structured-clones a previously validated model. The Worker revalidates it and processes one 4096-pop batch per received message. Each response returns control to the event loop. The parent sends pause after 4096 events, verifies a batch leaves the paused inspection unchanged, resumes to 8192 and cancels at that count. It starts a fresh experiment and sends 88 sequential batch messages for the 359262 events. A five-ms interval on the page records heartbeat gaps during the full execution.

| Browser              | Heartbeat ticks | Largest gap ms | Cancel round trip ms | Paused / resumed / cancelled pops |
| -------------------- | --------------: | -------------: | -------------------: | --------------------------------- |
| Chrome 159.0.8154.59 |             106 |            8.1 |                 10.0 | 4096 / 8192 / 8192                |
| Edge 159.0.4402.55   |              85 |            6.8 |                  4.1 | 4096 / 8192 / 8192                |

These are individual headless measurements on a blank page. They demonstrate main-thread progress, not an interactive frame-rate guarantee. Cancellation was sent between batches. A queued control message during a batch must also wait for that batch to finish.

## Cross-runtime comparison

- Node 22.20.0 SHA-256 `dfd1f5f637dba213042bd35590b3008954a9dfca0a4a9570e3761fc317b5cee0`
- Both browser SHA-256 values `ccfc37754fbc59d9fd560f00452e516b9e4a4d9414eebf6d4ed0d43f736fae44`

All counts and terminal state agreed. Five floating-point fields differed (SQL mean depth, total and mean wait, pooled mean wait and mean successful latency). The maximum absolute difference was 2.3283064365386963e-10 ms in the SQL wait sum. All passed the predeclared numerical bound.

The [evidence](data/browser.json) includes every field difference. The diagnostic evaluated matched uniform inputs with browser and Node Math.log1p. It found 10485 distinct arguments with different output bits. Substituting just those browser return values in an isolated Node replay reproduced the full browser hash in both cases. The diagnostic restored the native function in finally. The original comparison always uses native unmodified runtimes. Different math libraries can affect event order around close ties. Semantic agreement on this input cannot guarantee future cross-runtime equivalence.
