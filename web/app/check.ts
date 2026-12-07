import type { check } from "../../circuits/checker/check.js";

type Result = ReturnType<typeof check>;
let worker: Worker | undefined;
let next = 0;
const waiting = new Map<number, { done: (r: Result) => void; fail: (e: Error) => void }>();

/** `check(bytes)` in a worker. */
export function checkRule(bytes: Uint8Array): Promise<Result> {
  if (!worker) {
    worker = new Worker(new URL("./check.worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; result?: Result; error?: string }>) => {
      const job = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.result) job?.done(e.data.result);
      else job?.fail(new Error(e.data.error));
    };
    // a worker that cannot start must not leave the page saying "checking" for ever
    worker.onerror = () => {
      for (const job of waiting.values()) job.fail(new Error("the checker could not start; reload to retry"));
      waiting.clear();
      worker = undefined;
    };
  }
  const id = next++;
  return new Promise((done, fail) => {
    waiting.set(id, { done, fail });
    worker!.postMessage({ id, bytes });
  });
}
