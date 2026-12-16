import { Button, Notice, NoticeActions } from "@/components";
import { blockedParts, unreadableIds, type BlockedPart } from "./runReadiness";
import { isPlanesReason, otherPlanesAnalysis } from "./imagingChecks";
import type { Experiment } from "./useExperiment";

interface BlockedProps {
  ex: Experiment;
  onJump: (conditionId: string) => void;
  onLeftOut: () => void;
}

/** Why Run waits, with its one-click ways on: leave out the files that cannot be read, or show the first condition to fix.
    Files held back for different reasons are one notice each, every one with its own answer (`blockedParts`). */
export function BlockedNotice({ ex, onJump, onLeftOut }: BlockedProps) {
  const parts = ex.mapped.length && ex.mapped.every((p) => p.unreadable) ? blockedParts(ex.mapped, ex.draft) : [];
  if (parts.length > 1 && parts.map((p) => p.text).join(" ") === ex.blocked)
    return (
      <>
        {parts.map((part, i) => (
          <PartNotice key={part.kind} part={part} id={`run-blocked-${part.kind}`} ex={ex} onLeftOut={onLeftOut} offerOther={i === 0} />
        ))}
      </>
    );
  return <OneNotice ex={ex} onJump={onJump} onLeftOut={onLeftOut} />;
}

/** Files of the other shape (z-stacks under an analysis of single 2D images, or the other way round): the analysis of
    their shape, to offer instead. */
const otherShape = (ex: Experiment) => (ex.unreadable && [...ex.unreadable.values()].some(isPlanesReason) ? otherPlanesAnalysis(ex.analyses, ex.analysis) : undefined);

function OtherAnalysis({ ex, describedBy }: { ex: Experiment; describedBy: string }) {
  const fitting = otherShape(ex);
  if (!fitting) return null;
  return (
    <Button
      size="sm"
      aria-describedby={describedBy}
      onClick={() => {
        ex.setAnalysisId(fitting.id);
        ex.clearSubmitError();
      }}
    >
      {`Use ${fitting.title}`}
    </Button>
  );
}

/** One reason with its own answer: remove the blank, remove the condition, or leave the files out (r15 ood N9). */
function PartNotice({ part, id, ex, onLeftOut, offerOther }: { part: BlockedPart; id: string; ex: Experiment; onLeftOut: () => void; offerOther: boolean }) {
  const conditions = ex.draft.conditions.filter((c) => part.ids.includes(c.id));
  const names = conditions.map((c) => c.name.trim() || "it");
  const answer =
    part.kind === "files" ? (
      <Button
        size="sm"
        aria-describedby={id}
        onClick={() => {
          ex.leaveOutUnreadable(part.ids);
          onLeftOut();
        }}
      >
        {part.ids.length === 1 ? "Leave it out" : "Leave them out"}
      </Button>
    ) : part.kind === "whole" ? (
      <Button size="sm" aria-describedby={id} onClick={() => ex.out.removeConditions(part.ids)}>
        {names.length === 1 ? `Leave ${names[0]} out` : "Leave those conditions out"}
      </Button>
    ) : (
      <Button size="sm" aria-describedby={id} onClick={() => conditions.forEach((c) => c.blanks.forEach((path) => ex.dispatch({ type: "removeBlank", id: c.id, path })))}>
        {conditions.length === 1 ? `Remove the blank of ${names[0]}` : "Remove their blanks"}
      </Button>
    );
  return (
    <Notice>
      <span id={id}>{part.text}</span>
      <NoticeActions>
        {offerOther && <OtherAnalysis ex={ex} describedBy={id} />}
        {answer}
      </NoticeActions>
    </Notice>
  );
}

function OneNotice({ ex, onJump, onLeftOut }: BlockedProps) {
  const first = ex.checklist.find((item) => item.condition)?.condition;
  // the stacks leaving out lets the rest run: never a whole condition, nor stacks that fail only for their blank
  const unreadable = unreadableIds(ex.mapped.filter((p) => !p.whole && !p.blankless));
  const fitting = otherShape(ex);
  // a fit (the depth windows' or the structure sizes') failed: asking again is its answer
  const refit = !!ex.fitError && ex.blocked === ex.fitError;
  return (
    <Notice>
      <span id="run-blocked">{ex.blocked}</span>
      {(unreadable.length > 0 || first || fitting || refit) && (
        <NoticeActions>
          <OtherAnalysis ex={ex} describedBy="run-blocked" />
          {refit && (
            <Button size="sm" aria-describedby="run-blocked" onClick={ex.refit}>
              Fit again
            </Button>
          )}
          {unreadable.length > 0 && (
            <Button
              size="sm"
              aria-describedby="run-blocked"
              onClick={() => {
                ex.leaveOutUnreadable(unreadable);
                onLeftOut();
              }}
            >
              {unreadable.length === 1 ? "Leave it out" : "Leave them out"}
            </Button>
          )}
          {first && (
            <Button size="sm" onClick={() => onJump(first.id)} aria-describedby="run-blocked">
              {/* the condition, at the note that says why it cannot run (r15 quant walk S14) */}
              {`See why in ${first.name || "it"}`}
            </Button>
          )}
        </NoticeActions>
      )}
    </Notice>
  );
}
