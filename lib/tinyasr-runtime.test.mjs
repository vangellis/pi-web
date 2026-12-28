import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  getTinyAsrRuntimeState,
  getTinyAsrRuntimeStateForBase,
  subscribeTinyAsrRuntime,
} = await jiti.import("./tinyasr-runtime.ts");
const { TINYASR_DEFAULT_BASE_URL } = await jiti.import("./tinyasr.ts");

test("the shared tinyasr runtime starts empty and reports models only for its base", () => {
  assert.deepEqual(getTinyAsrRuntimeState(), { base: null, loaded: [], loading: [] });
  assert.deepEqual(getTinyAsrRuntimeStateForBase(TINYASR_DEFAULT_BASE_URL), {
    base: TINYASR_DEFAULT_BASE_URL,
    loaded: [],
    loading: [],
  });
  const unsubscribe = subscribeTinyAsrRuntime(() => {});
  assert.equal(typeof unsubscribe, "function");
  unsubscribe();
});
