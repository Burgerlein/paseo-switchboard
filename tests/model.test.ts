import { describe, expect, it } from "vitest";
import { modelName, runLine } from "../shared/composerView";

describe("model and effort in the pill", () => {
  it("gives model ids a short readable name", () => {
    expect(modelName("claude-opus-5-5")).toBe("Opus 5.5");
    expect(modelName("claude-sonnet-5-5")).toBe("Sonnet 5.5");
    expect(modelName("claude-haiku-5-5-20260101")).toBe("Haiku 5.5");
    expect(modelName("claude-fable-5-2")).toBe("Fable 5.2");
    expect(modelName("gpt-5.4")).toBe("gpt-5.4");
    expect(modelName(null)).toBeNull();
  });
  it("joins model, effort and usage, leaving out what is missing", () => {
    expect(runLine("claude-opus-5-5", "high", "5h 8 · 7d 60")).toBe("Opus 5.5 · high · 5h 8 · 7d 60");
    expect(runLine(null, "high", "5h 8")).toBe("high · 5h 8");
    expect(runLine("claude-opus-5-5", null, null)).toBe("Opus 5.5");
    expect(runLine(null, null, null)).toBeNull();
  });
});
