import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { Param } from "@/api/types";
import { SettingsForm } from "./SettingsForm";

const WINDOWS = { name: "auc_windows_um", label: "Depth ranges", help: "", kind: "windows", default: [[0, 100], "full"], advanced: false } as Param;

function Harness({ seen }: { seen: unknown[] }) {
  const [values, setValues] = useState<Record<string, unknown>>({ auc_windows_um: [[0, 100], "full"] });
  return (
    <>
      <SettingsForm
        params={[WINDOWS]}
        values={values}
        onChange={(n, v) => {
          seen.push(v);
          setValues({ ...values, [n]: v });
        }}
      />
      <button type="button" onClick={() => setValues({ auc_windows_um: [[0, 200]] })}>
        reset
      </button>
    </>
  );
}

describe("SettingsForm windows setting", () => {
  it("shows the windows as text, keeps what is typed and sends the parsed windows", () => {
    const seen: unknown[] = [];
    render(<Harness seen={seen} />);
    const box = screen.getByLabelText("Depth ranges") as HTMLInputElement;
    expect(box.value).toBe("0–100, full");
    fireEvent.change(box, { target: { value: "0-384, " } });
    expect(box.value).toBe("0-384, ");
    expect(seen).toEqual([[[0, 384]]]);
    fireEvent.click(screen.getByText("reset"));
    expect(box.value).toBe("0–200");
  });
});
