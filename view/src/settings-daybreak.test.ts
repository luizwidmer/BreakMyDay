import assert from "node:assert/strict";
import { test } from "node:test";
import { modelAccessEligibility, type DaybreakAvailability } from "./settings.ts";

const availability: DaybreakAvailability = { available: true, models: [
  { id: "gpt-6-sol", display_name: "GPT-6 Sol", standard_available: true, daybreak_blue_available: true },
  { id: "gpt-6-luna", display_name: "GPT-6 Luna", standard_available: true, daybreak_blue_available: true },
  { id: "gpt-6.1-sol", display_name: "GPT-6.1 Sol", standard_available: true, daybreak_blue_available: false },
] };

test("Daybreak selection accepts supported model and family alias", () => {
  assert.equal(modelAccessEligibility("gpt-6-luna", "daybreakBlue", availability).eligible, true);
  assert.equal(modelAccessEligibility("SOL 6", "daybreakBlue", availability).eligible, true);
});

test("Standard remains available when Daybreak is unsupported, without fallback", () => {
  assert.equal(modelAccessEligibility("gpt-6.1-sol", "standard", availability).eligible, true);
  assert.equal(modelAccessEligibility("gpt-6.1-sol", "daybreakBlue", availability).eligible, false);
  assert.match(modelAccessEligibility("gpt-6.1-sol", "daybreakBlue", availability).text, /unavailable/);
  assert.equal(modelAccessEligibility("inherit", "standard", availability).eligible, false);
  assert.equal(modelAccessEligibility("gpt-6-luna", "standard", { available: false, models: [] }).eligible, false);
});

test("external profiles require Standard and provide a clear recovery path", () => {
  const model = "api:p_synthetic/deepseek-flash";
  assert.equal(modelAccessEligibility(model, "standard", availability).eligible, true);
  assert.match(modelAccessEligibility(model, "standard", availability).text, /not applied/);
  assert.equal(modelAccessEligibility(model, "daybreakBlue", availability).eligible, false);
  assert.match(modelAccessEligibility(model, "daybreakBlue", availability).text, /Choose Standard/);
});
