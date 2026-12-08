import clsx from "clsx";
import { useState } from "react";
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
  const [pickOut, setPickOut] = useState(false);
  return (
    <div className={s.panel}>
      <div className={s.scroll}>
        <section className={s.section} aria-labelledby="exp-analysis">
          <h2 id="exp-analysis" className={s.h}>
            Analysis
          </h2>
          <div className={s.analyses} role="radiogroup" aria-labelledby="exp-analysis">
            {p.analyses.map((a) => {
              const on = a.id === p.analysis?.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={clsx(s.analysis, on && s.on)}
                  onClick={() => p.onAnalysis(a.id)}
                  onKeyDown={(ev) => {
                    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
                    ev.preventDefault();
                    const i = p.analyses.findIndex((x) => x.id === a.id);
                    const next = p.analyses[(i + (ev.key === "ArrowDown" ? 1 : p.analyses.length - 1)) % p.analyses.length]!;
                    p.onAnalysis(next.id);
                    (ev.currentTarget.parentElement?.children[p.analyses.indexOf(next)] as HTMLElement | undefined)?.focus();
                  }}
                  tabIndex={on || (!p.analysis && a === p.analyses[0]) ? 0 : -1}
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

        {p.params.length > 0 && (
          <section className={s.section} aria-labelledby="exp-settings">
            <h2 id="exp-settings" className={s.h}>
              Settings
            </h2>
            <SettingsForm params={p.params} values={p.settings} onChange={p.onSetting} channels={p.channels} />
          </section>
        )}

        <section className={s.section} aria-labelledby="exp-output">
          <h2 id="exp-output" className={s.h}>
            Results
          </h2>
          <Field label="Save results in" inline={false}>
            <Segmented
              label="Save results in"
              value={p.outputBase ? "folder" : "workspace"}
              onChange={(v) => {
                if (v === "workspace") p.onOutputBase(null);
                else setPickOut(true);
              }}
              options={[
                { value: "workspace", label: "FluoroStats results", title: "The results folder FluoroStats keeps for every run" },
                { value: "folder", label: "A folder I choose" },
              ]}
            />
          </Field>
          {p.outputBase && (
            <div className={s.outRow}>
              <span className={s.outPath} title={p.outputPreview ?? undefined}>
                {p.outputPreview ? `${basename(p.outputBase)} / ${basename(p.outputPreview)}` : basename(p.outputBase)}
              </span>
              <Button size="sm" variant="ghost" icon={<FolderSearch size={14} strokeWidth={1.75} />} onClick={() => setPickOut(true)}>
                Change
              </Button>
            </div>
          )}
          {pickOut && (
            <FolderPicker
              title="Save results in"
              start={p.outputBase ?? p.startFolder}
              mode={{
                kind: "folder",
                action: "Save in",
                onPick: (path) => {
                  p.onOutputBase(path);
                  setPickOut(false);
                },
              }}
              onCancel={() => setPickOut(false)}
            />
          )}
        </section>
      </div>

      <footer className={s.foot}>
        <div className={s.ready} aria-live="polite">
          {p.checking ? (
            <Spinner size={14} className={s.readyIcon} />
          ) : p.blocked ? (
            <CircleAlert size={15} strokeWidth={1.75} className={clsx(s.readyIcon, s.bad)} aria-hidden="true" />
          ) : (
            <CircleCheck size={15} strokeWidth={1.75} className={clsx(s.readyIcon, s.good)} aria-hidden="true" />
          )}
          <span>
            <strong className={s.readyLine}>{p.checking ? "Checking…" : p.blocked ? "Not ready yet" : "Ready to run"}</strong>
            <span className={s.readyText}>{p.readiness}</span>
          </span>
        </div>
        {p.checklist.length > 0 && (
          <ul className={s.checklist} aria-label="To fix before running">
            {p.checklist.map((item) => (
              <li key={item.key} className={s.check}>
                {item.condition ? (
                  <button type="button" className={s.checkLink} onClick={() => p.onJump(item.condition!.id)}>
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
        )}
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
    </div>
  );
}
