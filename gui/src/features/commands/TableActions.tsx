import { useState, type ReactNode } from "react";
import { Calculator, ChartColumn, Columns3, Scale, Users } from "lucide-react";
import type { CommandId } from "@/api/types";
import { Button, Dialog } from "@/components";
import { basename } from "@/lib/format";
import { CommandDialog } from "./CommandDialog";
import s from "./Commands.module.css";

const ACTIONS: { id: CommandId; text: string; icon: ReactNode }[] = [
  { id: "stats", text: "Compare groups…", icon: <Calculator size={14} strokeWidth={1.75} /> },
  { id: "power", text: "Plan sample size…", icon: <Users size={14} strokeWidth={1.75} /> },
  { id: "figure", text: "Make a figure…", icon: <ChartColumn size={14} strokeWidth={1.75} /> },
  { id: "agreement", text: "Agreement of two methods…", icon: <Scale size={14} strokeWidth={1.75} /> },
  // e.g. manual counts beside a run's table, which Agreement of two methods then compares
  { id: "join", text: "Add another table's columns…", icon: <Columns3 size={14} strokeWidth={1.75} /> },
];

function ActionButtons({ size, onChoose }: { size: "sm" | "md"; onChoose: (id: CommandId) => void }) {
  return (
    <div className={s.actions}>
      {ACTIONS.map((a) => (
        <Button key={a.id} variant={size === "sm" ? "quiet" : "secondary"} size={size} icon={a.icon} onClick={() => onChoose(a.id)}>
          {a.text}
        </Button>
      ))}
    </div>
  );
}

/** What can be run on a results table: statistics, sample-size planning, a figure, the agreement of two methods. */
export function TableActions({ path, size = "sm" }: { path: string; size?: "sm" | "md" }) {
  const [open, setOpen] = useState<CommandId | null>(null);
  return (
    <>
      <ActionButtons size={size} onChoose={setOpen} />
      {open && <CommandDialog command={open} input={path} onClose={() => setOpen(null)} />}
    </>
  );
}

/** A table picked in the library: choose what to run on it, then set it up. */
export function TableDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<CommandId | null>(null);
  if (chosen) return <CommandDialog command={chosen} input={path} onClose={onClose} />;
  return (
    <Dialog title={basename(path)} subtitle="A table with one row per sample and a column naming its group." onClose={onClose}>
      <ActionButtons size="md" onChoose={setChosen} />
    </Dialog>
  );
}
