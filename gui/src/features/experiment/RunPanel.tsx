import clsx from "clsx";
import { useState, type KeyboardEvent } from "react";
import { CircleAlert, CircleCheck, FolderSearch, Play } from "lucide-react";
import type { Analysis, AnalysisId, ChannelInfo, Param } from "@/api/types";
import { Button, Field, Notice, Segmented, SettingsForm, Spinner, type SettingValues } from "@/components";
import { basename } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import s from "./RunPanel.module.css";

export interface ChecklistItem {
  key: string;
  text: string;
  /** The condition it is about, for its colour and a jump link. */
  condition?: { id: string; name: string; color: string };
}

interface RunPanelProps {
  analyses: Analysis[];
  analysis: Analysis | undefined;
  onAnalysis: (id: AnalysisId) => void;
  params: Param[];
  settings: SettingValues;
  onSetting: (name: string, value: unknown) => void;
  channels: ChannelInfo[];
  outputBase: string | null;
  onOutputBase: (p: string | null) => void;
  outputPreview: string | null;
  startFolder: string | null;
  readiness: string;
  checking: boolean;
  checklist: ChecklistItem[];
  blocked: string | null;
  submitting: boolean;
  runLabel: string;
  submitError: string[];
  onRun: () => void;
  onJump: (conditionId: string) => void;
}

/** The right column: which analysis, its settings, where results go, and Run. */
export function RunPanel(p: RunPanelProps) {
  return (
    <div className={s.panel}>
      <div className={s.scroll}>
        <AnalysisPicker analyses={p.analyses} analysis={p.analysis} onAnalysis={p.onAnalysis} />

        {p.params.length > 0 && (
          <section className={s.section} aria-labelledby="exp-settings">
            <h2 id="exp-settings" className={s.h}>
              Settings
            </h2>
            <SettingsForm params={p.params} values={p.settings} onChange={p.onSetting} channels={p.channels} />
          </section>
        )}

        <ResultsLocation outputBase={p.outputBase} onOutputBase={p.onOutputBase} outputPreview={p.outputPreview} startFolder={p.startFolder} />
      </div>

      <RunFooter
        readiness={p.readiness}
        checking={p.checking}
        checklist={p.checklist}
        blocked={p.blocked}
        submitting={p.submitting}
        runLabel={p.runLabel}
        submitError={p.submitError}
        onRun={p.onRun}
        onJump={p.onJump}
      />
    </div>
  );
}

/** ↑/↓ on the radio group choose the previous/next analysis and move focus to it. */
function arrowKeys(analyses: Analysis[], from: Analysis, onAnalysis: (id: AnalysisId) => void) {
  return (ev: KeyboardEvent<HTMLButtonElement>) => {
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
    ev.preventDefault();
    const i = analyses.findIndex((x) => x.id === from.id);
    const next = analyses[(i + (ev.key === "ArrowDown" ? 1 : analyses.length - 1)) % analyses.length]!;
    onAnalysis(next.id);
    (ev.currentTarget.parentElement?.children[analyses.indexOf(next)] as HTMLElement | undefined)?.focus();
  };
}

function AnalysisPicker({ analyses, analysis, onAnalysis }: Pick<RunPanelProps, "analyses" | "analysis" | "onAnalysis">) {
  return (
    <section className={s.section} aria-labelledby="exp-analysis">
      <h2 id="exp-analysis" className={s.h}>
        Analysis
      </h2>
      <div className={s.analyses} role="radiogroup" aria-labelledby="exp-analysis">
        {analyses.map((a) => {
          const on = a.id === analysis?.id;
          return (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={clsx(s.analysis, on && s.on)}
              onClick={() => onAnalysis(a.id)}
              onKeyDown={arrowKeys(analyses, a, onAnalysis)}
              tabIndex={on || (!analysis && a === analyses[0]) ? 0 : -1}
            >
              <span className={s.radio} aria-hidden="true" />
              <span className={s.aTitle}>{a.title}</span>
              <span className={s.aInput}>{a.input === "folder" ? "Folder" : "Conditions"}</span>
              {on && <span className={s.aSummary}>{a.summary}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Where results go: FluoroStats' own folder, or one the user picks. */
function ResultsLocation({ outputBase, onOutputBase, outputPreview, startFolder }: Pick<RunPanelProps, "outputBase" | "onOutputBase" | "outputPreview" | "startFolder">) {
  const [pickOut, setPickOut] = useState(false);
  return (
    <section className={s.section} aria-labelledby="exp-output">
      <h2 id="exp-output" className={s.h}>
        Results
      </h2>
      <Field label="Save results in" inline={false}>
        <Segmented
          label="Save results in"
          value={outputBase ? "folder" : "workspace"}
          onChange={(v) => {
            if (v === "workspace") onOutputBase(null);
            else setPickOut(true);
          }}
          options={[
            { value: "workspace", label: "FluoroStats results", title: "The results folder FluoroStats keeps for every run" },
            { value: "folder", label: "A folder I choose" },
          ]}
        />
      </Field>
      {outputBase && (
        <div className={s.outRow}>
          <span className={s.outPath} title={outputPreview ?? undefined}>
            {outputPreview ? `${basename(outputBase)} / ${basename(outputPreview)}` : basename(outputBase)}
          </span>
          <Button size="sm" variant="ghost" icon={<FolderSearch size={14} strokeWidth={1.75} />} onClick={() => setPickOut(true)}>
            Change
          </Button>
        </div>
      )}
      {pickOut && (
        <FolderPicker
          title="Save results in"
          start={outputBase ?? startFolder}
          mode={{
            kind: "folder",
            action: "Save in",
            onPick: (path) => {
              onOutputBase(path);
              setPickOut(false);
            },
          }}
          onCancel={() => setPickOut(false)}
        />
      )}
    </section>
  );
}

function ReadyLine({ checking, blocked, readiness }: Pick<RunPanelProps, "checking" | "blocked" | "readiness">) {
  return (
    <div className={s.ready} aria-live="polite">
      {checking ? (
        <Spinner size={14} className={s.readyIcon} />
      ) : blocked ? (
        <CircleAlert size={15} strokeWidth={1.75} className={clsx(s.readyIcon, s.bad)} aria-hidden="true" />
      ) : (
        <CircleCheck size={15} strokeWidth={1.75} className={clsx(s.readyIcon, s.good)} aria-hidden="true" />
      )}
      <span>
        <strong className={s.readyLine}>{checking ? "Checking…" : blocked ? "Not ready yet" : "Ready to run"}</strong>
        <span className={s.readyText}>{readiness}</span>
      </span>
    </div>
  );
}

function Checklist({ items, onJump }: { items: ChecklistItem[]; onJump: (conditionId: string) => void }) {
  return (
    <ul className={s.checklist} aria-label="To fix before running">
      {items.map((item) => (
        <li key={item.key} className={s.check}>
          {item.condition ? (
            <button type="button" className={s.checkLink} onClick={() => onJump(item.condition!.id)}>
              <span className={s.checkSwatch} style={{ background: item.condition.color }} aria-hidden="true" />
              <span className={s.checkName}>{item.condition.name || "Unnamed condition"}</span>
            </button>
          ) : (
            <CircleAlert size={13} strokeWidth={1.75} className={s.checkIcon} aria-hidden="true" />
          )}
          <span className={s.checkText}>{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

type RunFooterProps = Pick<RunPanelProps, "readiness" | "checking" | "checklist" | "blocked" | "submitting" | "runLabel" | "submitError" | "onRun" | "onJump">;

/** Whether the run can start, what to fix first, and the Run button. */
function RunFooter(p: RunFooterProps) {
  return (
    <footer className={s.foot}>
      <ReadyLine checking={p.checking} blocked={p.blocked} readiness={p.readiness} />
      {p.checklist.length > 0 && <Checklist items={p.checklist} onJump={p.onJump} />}
      {p.submitError.length > 0 && (
        <Notice tone="error" title="The run did not start">
          {p.submitError.join(" ")}
        </Notice>
      )}
      <span className={s.runWrap} title={p.blocked ?? undefined}>
        <Button
          variant="primary"
          className={s.run}
          icon={<Play size={14} strokeWidth={2} />}
          disabled={!!p.blocked || p.checking}
          loading={p.submitting}
          onClick={p.onRun}
          aria-describedby={p.blocked ? "run-blocked" : undefined}
        >
          {p.runLabel}
        </Button>
      </span>
      {p.blocked && (
        <span id="run-blocked" className="visually-hidden">
          {p.blocked}
        </span>
      )}
    </footer>
  );
}
