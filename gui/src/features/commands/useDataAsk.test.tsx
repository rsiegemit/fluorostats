import { fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@/api/client";
import type { DataAnswer } from "@/api/types";
import { useDataAsk } from "./useDataAsk";

const refusal = new ApiError(409, "“run 2” is inside “Gel study”, which holds the conditions “Ctrl” and “Drug”, and FluoroStats never writes into your data without asking.", [], "data_folder", "/lab/Gel study", ["/lab/Gel study/run 2"]);

function Probe({ call, onError }: { call: (a: DataAnswer) => Promise<void>; onError: (e: unknown) => void }) {
  const { attempt, asking } = useDataAsk(onError);
  return (
    <>
      <button onClick={() => void attempt(call)}>Repeat</button>
      {asking}
    </>
  );
}

describe("useDataAsk (r13 ood M1)", () => {
  it("asks before a repeat writes among the data, and sends back the very folders it named", async () => {
    const answers: DataAnswer[] = [];
    const call = vi.fn(async (a: DataAnswer) => {
      answers.push(a);
      if (!a.confirm_output && !a.in_runs) throw refusal;
    });
    render(<Probe call={call} onError={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Repeat" }));
    expect(await screen.findByRole("alertdialog", { name: "Save into your data?" })).toHaveTextContent("“run 2” is inside “Gel study”");
    fireEvent.click(screen.getByRole("button", { name: "Save into “Gel study”" }));
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Repeat" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Keep in/ }));
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(answers).toEqual([{}, { confirm_output: ["/lab/Gel study/run 2"] }, {}, { in_runs: true }]);
  });

  it("passes any other failure on", async () => {
    const onError = vi.fn();
    render(<Probe call={() => Promise.reject(new Error("gone"))} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Repeat" }));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(new Error("gone")));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
