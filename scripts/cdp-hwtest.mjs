// CDP hardware test with a person as the judge: sends test patterns with different transfer options
// (rectangle grouping, drained or not) and asks after every step whether the panel matches the preview.
// Needs a dev build started with --remote-debugging-port=9222, the display connected, the screen mode
// "test pattern" and the Content Source Switcher off. See docs/testing.md.
// Usage: node scripts/cdp-hwtest.mjs [webSocketDebuggerUrl] [--with-optional] [--ref-gap <ms>] [--repeat <n>]
//        [--steps id1,id2]
//   --with-optional  also run the optional steps (negative control without draining, unaligned rectangles)
//   --ref-gap  extra pause after the reference frame, before the step's updates (default 0)
//   --repeat   run every step n times (intermittent faults need repetitions; default 1)
//   --steps    only these step ids (the reference step always runs once first)
"use strict";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const args = process.argv.slice(2);
const withOptional = args.includes("--with-optional");
let wsUrl = args.find((a) => a.startsWith("ws://"));
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const refGapMs = Math.max(0, Number(option("--ref-gap", "0")) || 0);
const repeat = Math.max(1, Math.floor(Number(option("--repeat", "1")) || 1));
const onlySteps = option("--steps", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

if (!wsUrl) {
  // Pick the app's main renderer page (not a website or template view).
  let targets;
  try {
    targets = await (await fetch("http://127.0.0.1:9222/json")).json();
  } catch {
    console.error(
      "Nothing listens on 127.0.0.1:9222. Quit every running instance first (tray icon > Quit, also the installed app:\n" +
        "the single-instance lock makes a second start exit at once), then start the dev build with\n" +
        "  npx electron . --remote-debugging-port=9222",
    );
    process.exit(1);
  }
  const main = targets.find((t) => t.type === "page" && t.url.startsWith("glimmer:") && t.url.includes("/renderer/"));
  if (!main) {
    console.error("Main renderer not found on port 9222. Start the app with --remote-debugging-port=9222.");
    process.exit(1);
  }
  wsUrl = main.webSocketDebuggerUrl;
}

const ws = new WebSocket(wsUrl);
let id = 0;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
}
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data.toString());
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
});
async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

const rl = createInterface({ input: stdin, output: stdout });
const results = [];
let began = false;
try {
  if (!(await evaluate("typeof window.__turing?.hwTest === 'object'"))) {
    throw new Error("window.__turing.hwTest missing: run a fresh dev build (npm run build), not a packaged app.");
  }
  if (!(await evaluate("window.__turing.getConnected()"))) {
    console.log("Not connected, connecting ...");
    await evaluate("window.__turing.connect()");
    if (!(await evaluate("window.__turing.getConnected()"))) throw new Error("Could not connect to the display.");
  }
  // The test pattern is not offered in the dropdown: switch to it here.
  await evaluate("window.__turing.showTestPattern()");
  const allSteps = await evaluate("window.__turing.hwTest.steps()");
  const unknown = onlySteps.filter((stepId) => !allSteps.some((s) => s.id === stepId));
  if (unknown.length > 0) throw new Error(`Unknown step id(s): ${unknown.join(", ")}`);
  const picked = allSteps.filter((s) =>
    onlySteps.length > 0 ? s.id === "reference" || onlySteps.includes(s.id) : withOptional || !s.optional,
  );
  // The reference step runs once; every other step `repeat` times.
  const steps = picked.flatMap((s) => (s.id === "reference" ? [s] : Array.from({ length: repeat }, () => s)));
  await evaluate("window.__turing.hwTest.begin()");
  began = true;
  const info = await evaluate("window.__turing.hwTest.info()");
  console.log(`Frame ${info.w}x${info.h}, extra gap after the reference ${refGapMs} ms, ${repeat} run(s) per step.`);

  console.log(`
Hardware test: ${steps.length} steps. Every step first sends the reference frame (takes a few seconds),
then its updates. The app preview shows what the panel must show at the end of the step.
Compare panel and preview closely: line kinks at block edges, shifted rows, stray pixels, wrong colours.
If the panel looks garbled even at the reference frame: answer "n", quit, replug USB, reconnect, start again.
`);

  for (const [index, step] of steps.entries()) {
    console.log(`\n[${index + 1}/${steps.length}] ${step.title}\n  Check: ${step.check}`);
    const go = (await rl.question("  Enter = run, s = skip, q = quit: ")).trim().toLowerCase();
    if (go === "q") break;
    if (go === "s") {
      results.push({ step: step.id, verdict: "skipped", gap: refGapMs });
      continue;
    }
    const running = evaluate(`window.__turing.hwTest.run(${JSON.stringify(step.id)}, ${refGapMs})`);
    running.catch(() => {}); // awaited below; avoids an unhandled rejection while waiting for Enter
    let paintMs = "";
    if (step.measurePaint) {
      const t0 = Date.now();
      await rl.question("  >>> Press Enter the moment the panel has FINISHED painting <<< ");
      paintMs = Date.now() - t0;
      console.log(`  Visible paint time: ${(paintMs / 1000).toFixed(1)} s`);
    }
    const sent = await running;
    if (sent.fullFrames > 0) console.log(`  Sent ${sent.fullFrames} full frame(s) in ${sent.fullMs} ms (host side).`);
    console.log(`  Sent ${sent.rects} rect(s), ${(sent.bytes / 1024).toFixed(1)} KiB, ${sent.ms} ms of updates.`);
    let verdict = "";
    while (verdict !== "y" && verdict !== "n") {
      verdict = (await rl.question("  Panel identical to the preview? [y/n]: ")).trim().toLowerCase();
    }
    const note = verdict === "n" ? (await rl.question("  What do you see (where, how many px)? ")).trim() : "";
    results.push({ step: step.id, verdict: verdict === "y" ? "ok" : "FAIL", gap: refGapMs, full: sent.fullFrames, fullMs: sent.fullMs, paintMs, rects: sent.rects, KiB: +(sent.bytes / 1024).toFixed(1), ms: sent.ms, note });
  }
} catch (e) {
  console.error("\nFAIL:", e.message);
  process.exitCode = 1;
} finally {
  if (began) await evaluate("window.__turing.hwTest.end()").catch((e) => console.error("end() failed:", e.message));
  rl.close();
  ws.close();
  if (results.length > 0) {
    console.log(`\nSummary (paste this into the conversation):`);
    console.table(results);
  }
}
