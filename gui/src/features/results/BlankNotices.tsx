import type { Run } from "@/api/types";
import { Notice } from "@/components";
import { basename, dirname } from "@/lib/format";
import { readRecord } from "@/lib/record";
import x from "./extras.module.css";

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** A file by its folder and name, as a condition names it. */
const shortPath = (path: string) => `${basename(dirname(path))}/${basename(path)}`;

/**
 * What a run did with blanks, above every view (run_config.json): files a folder run left
 * out of its samples because they are named as blanks, and stacks of a depth run deeper
 * than their blank, below whose last slice that slice's level was subtracted.
 */
export function BlankNotices({ run, className }: { run: Run; className?: string }) {
  const record = readRecord(run.config);
  if (!record || (record.blanksLeftOut.length === 0 && record.shortBlanks.length === 0)) return null;
  const { blanksLeftOut: left, shortBlanks: short } = record;
  return (
    <div className={className}>
      {left.length > 0 && (
        <Notice tone="info" title={`${plural(left.length, "file", "files")} left out as ${left.length === 1 ? "a blank" : "blanks"}`}>
          <p>Named as a blank (no-dye control), so not measured as a sample. If one is a sample, rename it and run the analysis again.</p>
          <ul className={x.failures} aria-label="Files left out as blanks">
            {left.map((p) => (
              <li key={p}>
                <span className={x.file}>{shortPath(p)}</span>
                <span>named as a blank</span>
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {short.length > 0 && (
        <Notice tone="warn" title={`The blank is shorter than ${plural(short.length, "stack", "stacks")}`}>
          <p>Below the blank&rsquo;s last slice, that slice&rsquo;s level is subtracted. Image the blank as deep as its samples to measure the background there.</p>
          <ul className={x.failures} aria-label="Stacks deeper than their blank">
            {short.map((b) => (
              <li key={`${b.group}/${b.stack}`}>
                <span className={x.file}>{`${b.group}/${b.stack}`}</span>
                <span>{`blank to ${b.blankDepth} µm of ${b.stackDepth} µm`}</span>
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}
