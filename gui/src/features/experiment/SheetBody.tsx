import { useEffect } from "react";
import type { Analysis } from "@/api/types";
import { Button, Notice, Skeleton } from "@/components";
import { useApp } from "@/app/store";
import { basename } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { FillCount } from "./FillCount";
import { ConditionSheet } from "./ConditionSheet";
import type { ManifestKind } from "./manifest";
import { StartPanel } from "./StartPanel";
import type { Kept } from "./useExperimentSetup";
import type { Experiment } from "./useExperiment";
import type { KindChoice } from "./useExperimentSetup";
import s from "./ExperimentWorkspace.module.css";
import { PLACEHOLDER } from "@/features/results/chartMargins";

interface SheetBodyProps {
  ex: Experiment;
  /** The "fill from a folder" picker is open. */
  refill: boolean;
  onRefill: (open: boolean) => void;
}

/** Under the header: notices about how the experiment came to be, then the folder input,
    the loading state, the start panel or the conditions. */
export function SheetBody({ ex, refill, onRefill }: SheetBodyProps) {
  const { startError, kindChoice, counts, startFolder, fill, apply, analyses } = ex;
  return (
    <div className={s.body}>
      {refill && (
        <div className={s.inset}>
          <FolderPicker
            title={counts.conditions ? "Replace the conditions with a folder's sub-folders" : "Fill from a folder"}
            tall
            start={startFolder}
            mode={{
              kind: "folder",
              action: "Fill from",
              summary: (f) => <FillCount folder={f} usesBlanks={ex.blanksUsed} />,
              onPick: (p) => {
                onRefill(false);
                void fill(p);
              },
            }}
            onCancel={() => onRefill(false)}
          />
        </div>
      )}
      {startError && (
        <div className={s.inset}>
          <Notice tone="error" title="Nothing was filled">
            {startError}
          </Notice>
        </div>
      )}
      {kindChoice && <KindChoiceNotice choice={kindChoice} analyses={analyses} onChoose={(k) => apply(kindChoice.manifest, kindChoice.path, k)} />}
      <SheetContent ex={ex} />
    </div>
  );
}


/** A saved experiment whose settings do not say which analysis it is for. */
function KindChoiceNotice({ choice, analyses, onChoose }: { choice: KindChoice; analyses: Analysis[]; onChoose: (kind: ManifestKind) => void }) {
  return (
    <div className={s.inset}>
      <Notice tone="info" live title={`Which analysis is ${basename(choice.path)} for?`}>
        Its settings do not say, and it would run as more than one. Choose the analysis to open it with.
        <span className={s.choiceRow} role="group" aria-label="Open as">
          {choice.choices.map((k) => (
            <Button key={k} size="sm" onClick={() => onChoose(k)}>
              {analyses.find((a) => a.id === k)?.title ?? k}
            </Button>
          ))}
        </span>
      </Notice>
    </div>
  );
}

/** The loading skeleton, the start panel, or the conditions: every analysis runs on the experiment's conditions. */
function SheetContent({ ex }: { ex: Experiment }) {
  const { sheetKind, loading, showSheet } = ex;
  // the stack open in Explore names its dataset, so its Fill is offered however Experiment was reached
  const openStack = useApp((st) => st.stackPath);
  // an experiment already set up is kept as it is: Set up the experiment fills only an empty one (`StartPanel`)
  const setFillOnArrival = useApp((st) => st.setFillOnArrival);
  const sheet = !!sheetKind && showSheet;
  useEffect(() => {
    if (sheet) setFillOnArrival(false);
  }, [sheet, setFillOnArrival]);
  if (loading) return <LoadingGhost label={loading} />;
  if (!sheetKind || !showSheet)
    return (
      <StartPanel
        startFolder={ex.startFolder}
        tunedOn={ex.tunedOn ?? openStack}
        onContinue={(kept) => ex.restore(kept as Kept)}
        onFill={(p) => void ex.fill(p)}
        usesBlanks={ex.blanksUsed}
        onEmpty={() => {
          ex.dispatch({ type: "addCondition" });
          ex.setStarted(true);
        }}
      />
    );
  return <ConditionSheet ex={ex} sheetKind={sheetKind} />;
}

function LoadingGhost({ label }: { label: string }) {
  return (
    <div className={s.loading} aria-busy="true" aria-label={label}>
      <p className={s.loadingText}>{label}</p>
      {[0, 1, 2].map((i) => (
        <div key={i} className={s.ghost}>
          <Skeleton width={PLACEHOLDER.sheet.title.w} height={PLACEHOLDER.sheet.title.h} />
          <Skeleton width="70%" height={PLACEHOLDER.sheet.line} />
          <Skeleton width="62%" height={PLACEHOLDER.sheet.line} />
        </div>
      ))}
    </div>
  );
}
