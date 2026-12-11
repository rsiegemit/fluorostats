import { describe, expect, it } from "vitest";
// through the registry first, as the app loads them (methods and analyses import each other)
import "./analyses";
import { censoredSentence } from "./methodsDepth";

describe("Methods on λ beyond the depths sampled", () => {
  it("says a λ comparison with a censored condition is not tested, as the tests do", () => {
    const text = censoredSentence(3);
    expect(text).toContain("a λ comparison involving a condition with censored stacks is not tested (its order is unknown)");
    expect(text).toContain("λ was right-censored in three stacks.");
    expect(text).not.toContain("rest on the measured stacks alone");
  });
  it("says nothing of stacks it has not read, and says none when none were", () => {
    expect(censoredSentence(null)).toBe("");
    expect(censoredSentence(0)).toBe("No stack's λ lay beyond the depths sampled (none was right-censored).");
  });
});
