import { useContext, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Planes, StackMeta } from "@/api/types";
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
    way to change it, which reads the stack and its previews again (r15 walk N16). */
export function ExplorePlanes({ path, meta }: { path: string; meta: StackMeta | undefined }) {
  const { answer, error } = useAnswerPlanes();
  const n = meta?.unlabelled_planes ?? 0;
  if (!n) return null;
  const said = meta?.planes;
  if (!said) return <PlanesQuestion n={1} planes={n} error={error} onAnswer={(planes) => void answer([path], planes)} />;
  const other: Planes = said === "z" ? "channels" : "z";
  return (
    <Notice tone="info" title="Planes as you said">
      <span id="planes-said">{`Its ${n} planes are read as ${PLANES_WORDS[said]}.`}</span>
      {error && <span role="alert"> {error}</span>}
      <NoticeActions>
        <Button size="sm" variant="quiet" onClick={() => void answer([path], other)} aria-describedby="planes-said">
          {`Read as ${PLANES_WORDS[other]}`}
        </Button>
      </NoticeActions>
    </Notice>
  );
}
