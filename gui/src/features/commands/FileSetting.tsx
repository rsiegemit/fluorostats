import { useState } from "react";
import type { Param } from "@/api/types";
import { Button, Field } from "@/components";
import { FolderPicker } from "@/features/library/FolderPicker";
import { basename, dirname } from "@/lib/format";
import s from "./Commands.module.css";

/** A command's second input file (a ground truth image, another table), chosen in the library's browser. */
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
          start={chosen ? dirname(chosen) : start}
          mode={{
            kind: p.kind === "table" ? "table" : "file",
            onPick: (path: string) => {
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
