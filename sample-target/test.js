import test from "node:test";
import assert from "node:assert";
import { checkValue } from "./index.js";

test("checkValue test", () => {
  assert.strictEqual(checkValue(1, 1), true);
  assert.strictEqual(checkValue(1, 2), false);
});
