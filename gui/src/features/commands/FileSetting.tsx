import { useState } from "react";
import type { Param } from "@/api/types";
import { Button, Field } from "@/components";
import { FolderPicker } from "@/features/library/FolderPicker";
import { basename } from "@/lib/format";
import s from "./Commands.module.css";

/** A command's second input file (e.g. the ground truth), chosen in the library's browser. */
export function FileSetting({ param: p, value, onChange, start }: { param: Param; value: unknown; onChange: (v: string) => void; start: string }) {
  const [picking, setPicking] = useState(false);
  const chosen = typeof value === "string" && value ? value : null;
  return (
    <>
      <Field label={p.label} help={p.help}>
        <span className={s.file}>
          <span className={s.fileName} title={chosen ?? undefined}>
            {chosen ? basename(chosen) : "None chosen"}
          </span>
          <Button size="sm" onClick={() => setPicking(!picking)} aria-expanded={picking}>
            {chosen ? "Change…" : "Choose…"}
          </Button>
        </span>
      </Field>
      {picking && (
        <FolderPicker
          title={p.label}
          start={chosen ?? start}
          mode={{
            kind: "file",
            onPick: (path) => {
              onChange(path);
              setPicking(false);
            },
          }}
          onCancel={() => setPicking(false)}
        />
      )}
    </>
  );
}
