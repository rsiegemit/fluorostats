import { Button, Notice } from "@/components";
import type { Analysis } from "@/api/types";
import { memoryText, poolLabel, poolingText, regionSize } from "./budgetText";
import type { PreviewBudget } from "./usePreviewBudget";

/**
 * Under the preview's status, for a stack too large to preview whole on this computer:
 * the preview runs on a central region, said so with what the whole would need and how
 * to fit it; or, once the whole stack was asked for anyway, what that risks.
 */
export function RegionNote({ budget, analysis }: { budget: PreviewBudget; analysis: Analysis }) {
  const e = budget.estimate;
  if (!e || e.fits) return null;
  const pool = poolingText(e, poolLabel(analysis));
  if (budget.region) {
    return (
      <Notice tone="info" title={`Previewing the central ${regionSize(budget.region)}`}>
        The whole stack would need {memoryText(e)}. {pool}{" "}
        <Button size="sm" onClick={() => budget.setWhole(true)}>
          Preview the whole stack
        </Button>
      </Notice>
    );
  }
  return (
    <Notice title="The whole stack may not fit in memory">
      It needs {memoryText(e)}, so the preview may be very slow or stop. {pool}{" "}
      {e.region && (
        <Button size="sm" onClick={() => budget.setWhole(false)}>
          Preview the central region
        </Button>
      )}
    </Notice>
  );
}
