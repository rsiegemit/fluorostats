import { act, fireEvent, render, screen } from "@testing-library/react";
import { Field, useFieldDescription } from "./Field";
import { FocusHelpLine, FocusHelpProvider } from "./FocusHelp";

// The help of the control the keyboard is on, in a line of constant height at the panel's foot
function Input({ id }: { id: string }) {
  return <input id={id} aria-describedby={useFieldDescription()} />;
}

const Panel = ({ withLine = true }: { withLine?: boolean }) => (
  <FocusHelpProvider>
    <Field label="Sensitivity" help="Multiplies the automatic threshold." htmlFor="sens">
      <Input id="sens" />
    </Field>
    <Field label="Smoothing" help="Blurs before thresholding." htmlFor="smooth">
      <Input id="smooth" />
    </Field>
    {withLine && <FocusHelpLine />}
  </FocusHelpProvider>
);

const line = () => document.querySelector("[data-focus-help]") as HTMLElement;
const tabTo = (name: string) => {
  fireEvent.keyDown(window, { key: "Tab" });
  act(() => screen.getByRole("textbox", { name }).focus());
};

describe("the help line of a settings panel", () => {
  // jsdom has no :focus-visible: the keyboard's focus is what `navigating` and a focused element make it
  beforeEach(() => {
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? this === document.activeElement : matches.call(this, selector);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    // jsdom has none: a test that stands one in leaves nothing behind
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it("says the help of the control the keyboard is on, and nothing once focus leaves it", () => {
    render(<Panel />);
    expect(line()).toBeEmptyDOMElement();
    tabTo("Sensitivity");
    // the line names the setting it speaks of, then says its help
    expect(line()).toHaveTextContent("Sensitivity Multiplies the automatic threshold.");
    tabTo("Smoothing");
    expect(line()).toHaveTextContent("Blurs before thresholding.");
    act(() => screen.getByRole("textbox", { name: "Smoothing" }).blur());
    expect(line()).toBeEmptyDOMElement();
  });

  it("is hidden from assistive technology: the control already reads the same sentence as its description", () => {
    render(<Panel />);
    tabTo("Sensitivity");
    expect(line()).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("textbox", { name: "Sensitivity" })).toHaveAccessibleDescription("Multiplies the automatic threshold.");
  });

  it("is not where a press of the pointer puts the help: focus the keyboard did not move there says nothing", () => {
    render(<Panel />);
    fireEvent.pointerDown(window);
    act(() => screen.getByRole("textbox", { name: "Sensitivity" }).focus());
    expect(line()).toBeEmptyDOMElement();
  });

  it("brings the control into view the moment the line takes its room, not a frame later", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<Panel />);
    tabTo("Sensitivity");
    // no frame has passed: whatever looks at the page now sees the control above the line
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole("textbox", { name: "Sensitivity" }));
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("does not scroll for a help the tooltip says: no line took any room", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<Panel withLine={false} />);
    tabTo("Sensitivity");
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("gives the help to a tooltip where the panel has no line on screen", () => {
    render(<Panel withLine={false} />);
    tabTo("Sensitivity");
    expect(screen.getByRole("tooltip")).toHaveTextContent("Multiplies the automatic threshold.");
  });
});
