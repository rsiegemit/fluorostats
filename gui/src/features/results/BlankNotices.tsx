import { useId, useState, type ReactNode } from "react";
import type { Analysis, Run } from "@/api/types";
import { Notice } from "@/components";
import { basename, dirname, fmtNumber, listed, sig3 } from "@/lib/format";
import { readRecord, withoutLeftOut, type AutoLeftOut, type ShortBlank, type SizedBlank } from "@/lib/record";
import { said, sampleName } from "./board/words";
import x from "./extras.module.css";

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** A file by its folder and name, as a condition names it. */
const shortPath = (path: string) => `${basename(dirname(path))}/${basename(path)}`;

function FileList({ label, paths, why }: { label: string; paths: string[]; why: string }) {
  return (
    <ul className={x.failures} aria-label={label}>
      {paths.map((p) => (
        <li key={p}>
          <span className={x.file}>{shortPath(p)}</span>
          <span>{why}</span>
        </li>
      ))}
    </ul>
  );
}

/** Why the run left a file out by itself, beside the file (r14 corr M-D, H-B). */
const autoWhy = (e: AutoLeftOut): string =>
  e.why === "empty"
    ? "empty (0 bytes): nothing to read"
    : e.why === "copy"
      ? `a copy in another format; ${e.kept ? basename(e.kept) : "its other copy"} measured`
      : e.why === "preview"
        ? "a preview beside its raw stack"
        : e.why === "picture"
          ? "a single picture, not a z-stack"
          : "in an earlier run's output folder";

function AutoList({ left }: { left: readonly AutoLeftOut[] }) {
  return (
    <ul className={x.failures} aria-label="Files the run left out by itself">
      {left.map((e) => (
        <li key={e.file}>
          <span className={x.file}>{shortPath(e.file)}</span>
          <span>{autoWhy(e)}</span>
        </li>
      ))}
    </ul>
  );
}

const isRecord = (o: unknown): o is Record<string, unknown> => typeof o === "object" && o !== null && !Array.isArray(o);

/** The extra fields a run recorded and did not measure (resolved.groups[].stacks with role "aux"), by path: of an
    analysis the catalog says records them unmeasured (`extras_unmeasured`; `cli_paths`: role "aux" in a --conditions file). */
export function extrasNotMeasured(run: Pick<Run, "tool" | "config">, analyses: readonly Analysis[] | undefined): string[] {
  const tool = isRecord(run.config) && typeof run.config.tool === "string" ? run.config.tool : run.tool;
  if (!tool || !analyses?.find((a) => a.id === tool)?.extras_unmeasured) return [];
  const resolved = isRecord(run.config) ? run.config.resolved : null;
  const groups = isRecord(resolved) && Array.isArray(resolved.groups) ? resolved.groups.filter(isRecord) : [];
  return groups.flatMap((g) => (Array.isArray(g.stacks) ? g.stacks.filter(isRecord) : [])).flatMap((st) => (st.role === "aux" && typeof st.path === "string" ? [st.path] : []));
}

/** A notice folded to its one-line title; its reasons and list open beneath on request, so it never pushes the results
    off a laptop screen. */
function Folded({ tone, title, children }: { tone: "info" | "warn"; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const body = useId();
  const said = useId();
  return (
    <Notice tone={tone} title={title}>
      {/* "Show" is described by the note it opens, never a bare name to a screen reader (a11y R12) */}
      <span id={said} hidden>
        {title}
      </span>
      <button type="button" className={x.unfold} aria-expanded={open} aria-controls={body} aria-describedby={said} onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Show"}
      </button>
      {open && <div id={body}>{children}</div>}
    </Notice>
  );
}

/** Stacks of a depth run whose blank was imaged at another (Y, X) size: its per-slice level was subtracted all the same. */
function SizedBlanks({ sized }: { sized: readonly SizedBlank[] }) {
  const px = ([y, x]: readonly [number, number]) => `${y} × ${x}`;
  // the blanks by their conditions, never "the blank" when there are several (L21)
  const groups = [...new Set(sized.map((b) => b.group))];
  // numbers for names are conditions by number ("conditions 1 and 2"), never "the blanks of 1 and 2" (r13 walk-2 L19)
  const named = groups.every((g) => said(g) !== g) ? `condition${groups.length === 1 ? "" : "s"} ${listed(groups)}` : listed(groups.map(said));
  const whose = `The blank${groups.length === 1 ? "" : "s"} of ${named} ${groups.length === 1 ? "was" : "were"}`;
  return (
    <Folded tone="info" title={`${whose} imaged at another size than ${plural(sized.length, "stack", "stacks")}`}>
      <p>Only the blank&rsquo;s level in each slice is subtracted, so its size does not enter the result.</p>
      <ul className={x.failures} aria-label="Stacks imaged at another size than their blank">
        {sized.map((b) => (
          <li key={`${b.group}/${b.stack}`}>
            <span className={x.file}>{stackOf(b)}</span>
            <span>{`${px(b.stackYX)} pixels; blank ${px(b.blankYX)}`}</span>
          </li>
        ))}
      </ul>
    </Folded>
  );
}

/** A shortfall too small to warn about: at most this share of the stack's depth. */
const TINY_SHARE = 0.02;
// within float error of the share: 240 − 235.2 µm is 2 %, not a hair more
const tiny = (b: ShortBlank) => b.stackDepth > 0 && (b.stackDepth - b.blankDepth) / b.stackDepth <= TINY_SHARE * (1 + Number.EPSILON * 16);

/** A stack by its own name, its condition in front only when the name does not already say it ("4h_2", "Short blank/sample 1"). */
function stackOf(b: Pick<ShortBlank, "group" | "stack">): string {
  const says = (name: string) => name.toLowerCase().includes(b.group.toLowerCase());
  const own = sampleName(b.stack, b.group);
  if (says(own)) return own; // "4h 4h_2" → "4h_2"
  return says(b.stack) ? b.stack : `${b.group}/${b.stack}`;
}

/** Each stack once, by its condition and name (a record may list one twice). */
const eachOnce = (short: readonly ShortBlank[]) => [...new Map(short.map((b) => [`${b.group}/${b.stack}`, b])).values()];

/** "4.8–24 µm", "24 µm": how much deeper the stacks reach than their blank. */
function gapSpan(short: readonly ShortBlank[]): string {
  const gaps = short.map((b) => b.stackDepth - b.blankDepth);
  const [lo, hi] = [sig3(Math.min(...gaps)), sig3(Math.max(...gaps))];
  return lo === hi ? `${hi}\u00a0µm` : `${lo}–${hi}\u00a0µm`;
}

/**
 * The deep stacks' notice, naming the condition whose blank it is: "Gel A's blank is shallower than 2 of its stacks (by
 * 4.8–24 µm)"; for several conditions "The blanks are shallower than 6 of the stacks (by 4.8–24 µm)" (paper 11, fd L9).
 */
export function shortTitle(short: readonly ShortBlank[], shared = 0): string {
  const stacks = eachOnce(short);
  const groups = [...new Set(stacks.map((b) => b.group))];
  const n = stacks.length;
  // every condition shares the same blanks (`shared` of them): never one condition's "its blank" (r13 paper N8)
  if (shared > 0) return `The shared ${shared === 1 ? "blank is" : "blanks are"} shallower than ${n === 1 ? "1 stack" : `${n} stacks`} (by ${gapSpan(stacks)})`;
  if (groups.length === 1 && groups[0]) return `${groups[0]}\u2019s blank is shallower than ${n} of its stacks (by ${gapSpan(stacks)})`;
  return `The blanks are shallower than ${n} of the stacks (by ${gapSpan(stacks)})`;
}

/** How many blanks every condition shares, the same files in each (the Record's "Every condition shares the same 6 blanks"); 0 when they differ. */
function sharedBlanks(conditions: readonly { background: readonly string[] }[]): number {
  const key = (c: { background: readonly string[] }) => [...c.background].sort().join("\u0000");
  return conditions.length > 1 && conditions[0]!.background.length > 0 && conditions.every((c) => key(c) === key(conditions[0]!)) ? conditions[0]!.background.length : 0;
}

/** Every blank short by a sliver: one quiet line, not a warning. */
function ShortNote({ short }: { short: ShortBlank[] }) {
  const gap = Math.max(...short.map((b) => b.stackDepth - b.blankDepth));
  const share = Math.max(...short.map((b) => (b.stackDepth - b.blankDepth) / b.stackDepth));
  const pct = Number((share * 100).toPrecision(2));
  return (
    <p className={x.note} role="note">
      {`The blank ends up to ${sig3(gap)} µm (${pct}\u00a0%) above the bottom of ${plural(short.length, "stack", "stacks")} (${short.map(stackOf).join(", ")}); below its last slice, that slice's level is subtracted.`}
    </p>
  );
}

/**
 * What a run did with blanks, above every view (run_config.json): files a folder run left
 * out of its samples, as label images or masks or chosen as blanks before the run; files named like blanks that were
 * measured as samples; stacks of a depth run deeper than their blank, below whose last
 * slice that slice's level was subtracted; and stacks imaged at another size than their blank. Each is one line until
 * opened. Files the user left out for another reason (`leftOut`, the job's) are not said to be blanks.
 */
export function BlankNotices({ run, analyses, leftOut, className }: { run: Run; analyses: readonly Analysis[] | undefined; leftOut?: readonly string[]; className?: string }) {
  const record = readRecord(withoutLeftOut(run.config, leftOut));
  const { blanksLeftOut: left, blankNamedSamples: kept, shortBlanks: short, sizedBlanks: sized, labelsLeftOut: labels, autoLeftOut: auto } = record ?? { blanksLeftOut: [], blankNamedSamples: [], shortBlanks: [], sizedBlanks: [], labelsLeftOut: [], autoLeftOut: [] };
  const extras = extrasNotMeasured(run, analyses);
  if (left.length + kept.length + short.length + sized.length + labels.length + auto.length + extras.length === 0) return null;
  const shortList = (
    <ul className={x.failures} aria-label="Stacks deeper than their blank">
      {eachOnce(short).map((b) => (
        <li key={`${b.group}/${b.stack}`}>
          <span className={x.file}>{stackOf(b)}</span>
          <span>{`blank to ${fmtNumber(b.blankDepth, 1)} µm of ${fmtNumber(b.stackDepth, 1)} µm`}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className={className}>
      {labels.length > 0 && (
        <Folded tone="info" title={`${plural(labels.length, "file", "files")} left out as ${labels.length === 1 ? "a label image or mask" : "label images or masks"}`}>
          <p>Named like ground truth for scoring a segmentation, so not measured as samples. If one is a sample, run the analysis again and measure it.</p>
          <FileList label="Files left out as label images" paths={labels} why="left out as a label image" />
        </Folded>
      )}
      {auto.length > 0 && (
        <Folded tone="info" title={`${plural(auto.length, "file", "files")} in the folder left out by the run itself`}>
          <p>Not measured as samples: an empty file has nothing to read, a picture saved again in another format is measured once, from its raw or lossless copy, a preview is measured as its raw stack, and a single picture is no z-stack.</p>
          <AutoList left={auto} />
        </Folded>
      )}
      {extras.length > 0 && (
        <Folded tone="info" title={`${plural(extras.length, "extra field", "extra fields")} not measured`}>
          <p>Marked as extra fields in Experiment: recorded with their condition, never measured or counted as samples by this analysis.</p>
          <FileList label="Extra fields not measured" paths={extras} why="recorded as an extra field" />
        </Folded>
      )}
      {left.length > 0 && (
        <Folded tone="info" title={`${plural(left.length, "file", "files")} left out as ${left.length === 1 ? "a blank" : "blanks"}`}>
          <p>Chosen as {left.length === 1 ? "a blank" : "blanks"} (no-dye control) before the run, so not measured as samples. If one is a sample, run the analysis again and keep it.</p>
          <FileList label="Files left out as blanks" paths={left} why="chosen as a blank" />
        </Folded>
      )}
      {kept.length > 0 && (
        <Folded tone="info" title={`${plural(kept.length, "file", "files")} named like ${kept.length === 1 ? "a blank" : "blanks"}, measured as ${kept.length === 1 ? "a sample" : "samples"}`}>
          <p>Their names look like blanks (no-dye controls), and they were measured as samples. If one is a blank, run the analysis again and use it as one.</p>
          <FileList label="Files named like blanks, measured as samples" paths={kept} why="measured as a sample" />
        </Folded>
      )}
      {short.length > 0 && short.every(tiny) && <ShortNote short={short} />}
      {short.length > 0 && !short.every(tiny) && (
        <Folded tone="warn" title={shortTitle(short, sharedBlanks(record?.conditions ?? []))}>
          <p>Below the blank&rsquo;s last slice, that slice&rsquo;s level is subtracted. Image the blank as deep as its samples to measure the background there.</p>
          {/* folded already: the list shows whole once Show opens the notice */}
          {shortList}
        </Folded>
      )}
      {sized.length > 0 && <SizedBlanks sized={sized} />}
    </div>
  );
}
