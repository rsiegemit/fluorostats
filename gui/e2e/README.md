# End-to-end tests

Playwright drives the built interface (`npm run build` first) against the real backend over synthetic fixtures
(`scripts/e2e_server.py`), in Chromium, Firefox and WebKit: `npx playwright test --project=<browser>`.

## Known issue: WebKit on the Linux CI runner

On GitHub's Ubuntu runner, WebKit has no GPU and renders through software GL. Its page process
sometimes aborts in libepoxy, and WebKit's own output (logged on the WebKit job, `DEBUG=pw:browser`) shows:

```
WPEWebProcess: ../src/dispatch_common.c:872: epoxy_get_proc_address: Assertion `0 && "Couldn't find current GLX or EGL context.\n"' failed.
```

Most of these aborts go unnoticed: one green WebKit run logged 37 of them. When one hits the page a test is driving,
the test fails with "Target crashed", "Page closed" or "Target page, context or browser has been closed", and its retry
passes.

This is WebKit's graphics on the runner, not the app. Matched to the tests running at the time, the aborts are spread
over 22 spec files, among them Results and chart tests that use no WebGL. Releasing the viewer's WebGL context on
unmount (`compositor.ts`) did not stop them. A failure with one of those messages on WebKit alone, whose retry passes,
is this issue; look at the job log for the assertion at the time of the failure before treating it as a flake in the test.
