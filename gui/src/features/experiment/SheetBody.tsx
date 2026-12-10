import type { Analysis } from "@/api/types";
import { Button, Notice, Skeleton } from "@/components";
import { useApp } from "@/app/store";
import { basename } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { FillCount } from "./FillCount";
import { ConditionSheet } from "./ConditionSheet";
import { FolderInput } from "./FolderInput";
import type { ManifestKind } from "./manifest";
import { StartPanel } from "./StartPanel";
import type { Kept } from "./useExperimentSetup";
import type { Experiment } from "./useExperiment";
import type { KindChoice } from "./useExperimentSetup";
import s from "./ExperimentWorkspace.module.css";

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

/** The folder analysis's input, the loading skeleton, the start panel, or the conditions. */
function SheetContent({ ex }: { ex: Experiment }) {
  const { sheetKind, analysis, loading, showSheet } = ex;
  // the stack open in Explore names its dataset, so its Fill is offered however Experiment was reached
  const openStack = useApp((st) => st.stackPath);
  const conditionParam = ex.params.find((p) => p.name === "condition_from");
  // a folder analysis reads a folder by itself until the experiment has stacks: then it runs on their conditions
  if (!sheetKind && analysis)
    return (
      <FolderInput
        analysis={analysis.id}
        folder={ex.effectiveInput}
        onFolder={ex.setInputDir}
        conditionParam={conditionParam}
        // the setting, else the command's own default as the catalog serves it
        conditionFrom={String(ex.settings.condition_from ?? conditionParam?.default ?? "")}
        onConditionFrom={(v) => ex.setSetting("condition_from", v)}
      />
    );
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
          <Skeleton width={160} height={16} />
          <Skeleton width="70%" height={12} />
          <Skeleton width="62%" height={12} />
        </div>
      ))}
    </div>
  );
}
