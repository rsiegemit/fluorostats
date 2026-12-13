import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Analysis, AnalysisId, Planes, StackMeta } from "@/api/types";
import { analysisUnfit } from "./requests";
import { Button, Notice, NoticeActions } from "@/components";
import { recheck } from "@/features/experiment/thumbs";

/** The question about planes a file does not name: `n` files, the most planes one has (r14 ood M5). */
export const planesQuestionText = (n: number, planes: number) =>
  `${n === 1 ? `This file does not say whether its ${planes} planes are` : `${n} files do not say whether their planes (up to ${planes}) are`} z-slices of one stack or channels of one image. Which are they?`;

/** Tell the server what the planes of `paths` are, then read every stack, header and preview again with it. */
export function useAnswerPlanes() {
  // the app's client; none where a question is drawn alone (a test), which then has nothing to read again
  const queryClient = useContext(QueryClientContext);
  const [error, setError] = useState<string | null>(null);
  const answer = async (paths: readonly string[], planes: Planes) => {
    setError(null);
    try {
      await api.answerPlanes(paths, planes);
      // every picture, header and preview of them is read again, the planes as said
      recheck(paths);
      await queryClient?.invalidateQueries();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };
  return { answer, error };
}

/**
 * Asked when a file of a few planes does not say what they are: z-slices are read until the user says, never
 * channels taken silently, and the answer is never assumed: a question until it is given.
 */
export function PlanesQuestion({ n, planes, onAnswer, error = null }: { n: number; planes: number; onAnswer: (planes: Planes) => void; error?: string | null }) {
  return (
    <Notice title="Z-slices or channels?">
      <span id="planes-question">{planesQuestionText(n, planes)} Until you say, they are read as z-slices.</span>
      {error && <span role="alert"> {error}</span>}
      <NoticeActions>
        <Button size="sm" onClick={() => onAnswer("z")} aria-describedby="planes-question">
          Z-slices of one stack
        </Button>
        <Button size="sm" onClick={() => onAnswer("channels")} aria-describedby="planes-question">
          Channels of one image
        </Button>
      </NoticeActions>
    </Notice>
  );
}

export const PLANES_WORDS: Record<Planes, string> = { z: "z-slices of one stack", channels: "channels of one image" };

/** Explore's question on the open stack, while its planes are unnamed and unanswered; once answered, the answer with a
    way to change it, which reads the stack and its previews again (r15 walk N16). After either answer an analysis the
    stack no longer fits gives way to one it does (`useRefitAfterPlanes`). */
export function ExplorePlanes({ path, meta, analyses, analysis, choose }: { path: string; meta: StackMeta | undefined; analyses: readonly Analysis[]; analysis: Analysis; choose: (id: AnalysisId) => void }) {
  const { answer, error } = useAnswerPlanes();
  const refit = useRefitAfterPlanes(analyses, analysis, meta, choose);
  const n = meta?.unlabelled_planes ?? 0;
  const told = (planes: Planes) => void answer([path], planes).then((ok) => ok && refit(planes));
  if (!n) return null;
  const said = meta?.planes;
  if (!said) return <PlanesQuestion n={1} planes={n} error={error} onAnswer={told} />;
  const other: Planes = said === "z" ? "channels" : "z";
  return (
    <Notice tone="info" title="Planes as you said">
      <span id="planes-said">{`Its ${n} planes are read as ${PLANES_WORDS[said]}.`}</span>
      {error && <span role="alert"> {error}</span>}
      <NoticeActions>
        <Button size="sm" variant="quiet" onClick={() => told(other)} aria-describedby="planes-said">
          {`Read as ${PLANES_WORDS[other]}`}
        </Button>
      </NoticeActions>
    </Notice>
  );
}

/**
 * Once the open stack's planes are answered and it is read again: an analysis it no longer fits as read (3D network on
 * channels of one image) gives way to the first that does, never kept selected with no word of why (r15 ood N19).
 * Returns what the question's answer calls.
 */
export function useRefitAfterPlanes(analyses: readonly Analysis[], analysis: Analysis, meta: StackMeta | undefined, choose: (id: AnalysisId) => void) {
  const [asked, setAsked] = useState<Planes | null>(null);
  useEffect(() => {
    if (!asked || !meta?.shape || meta.planes !== asked) return;
    setAsked(null);
    const [channels, slices] = meta.shape;
    if (!analysisUnfit(analysis, slices, channels)) return;
    const fits = analyses.find((a) => a.previewable && !analysisUnfit(a, slices, channels));
    if (fits) choose(fits.id);
  }, [asked, meta, analysis, analyses, choose]);
  return setAsked;
}
