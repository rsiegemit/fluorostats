import { countSentence, SPEAK_EVERY_S, speakNow } from "./progressSpeech";

describe("the run's count, spoken", () => {
  it("is spoken whenever it changed and the quiet time has passed, so it never lags the screen by more than that", () => {
    const last = { done: 6, at: 100 };
    expect(speakNow(last, 8, 100 + SPEAK_EVERY_S)).toBe(true);
    // a burst of stacks within the quiet time waits for it, then the latest count is said
    expect(speakNow(last, 8, 101)).toBe(false);
    expect(speakNow(last, 6, 200)).toBe(false);
  });
  it("reads as the screen's readout does, with its spaces", () => {
    expect(countSentence(8, 29)).toBe("8 of 29 stacks measured");
    expect(countSentence(0, 29)).toBe("0 of 29 stacks measured");
    expect(countSentence(1, 1)).toBe("1 of 1 stack measured");
    expect(countSentence(1, null)).toBe("1 stack measured");
  });
  it("counts a 2D run's images as images (r15 hardcoded G4)", () => {
    expect(countSentence(3, 21, "image")).toBe("3 of 21 images measured");
    expect(countSentence(1, null, "image")).toBe("1 image measured");
  });
});
