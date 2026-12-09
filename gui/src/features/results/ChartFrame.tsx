import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { Download, Table2 } from "lucide-react";
import { Button } from "@/components";
import { savePng, saveSvg } from "@/lib/chartExport";
import s from "./charts.module.css";
import ct from "./ContrastsTable.module.css";

/** The chart's SVG: the first drawing with an image role inside the nearest chart frame (`data-chart`). */
const chartSvg = (e: MouseEvent<HTMLElement>) => e.currentTarget.closest("[data-chart]")?.querySelector<SVGSVGElement>("svg[role='img']") ?? null;

/** Save buttons for the chart they sit in (any element marked `data-chart`): SVG as drawn, or PNG at twice the size. */
export function ChartActions({ title }: { title: string }) {
  const [error, setError] = useState<string | null>(null);
  const run = (e: MouseEvent<HTMLButtonElement>, save: (svg: SVGSVGElement) => void | Promise<void>) => {
    const svg = chartSvg(e);
    setError(null);
    if (!svg) return setError("Nothing to save yet.");
    Promise.resolve(save(svg)).catch((err: unknown) => setError(`Could not save: ${err instanceof Error ? err.message : String(err)}.`));
  };
  return (
    <span className={s.actions}>
      <Button variant="ghost" size="sm" icon={<Download size={13} strokeWidth={1.75} />} aria-label={`Save ${title} as SVG`} onClick={(e) => run(e, (svg) => saveSvg(svg, title))}>
        SVG
      </Button>
      <Button variant="ghost" size="sm" icon={<Download size={13} strokeWidth={1.75} />} aria-label={`Save ${title} as PNG`} onClick={(e) => run(e, (svg) => savePng(svg, title))}>
        PNG
      </Button>
      {error && (
        <span className={s.actionError} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

/** The numbers a chart draws, as a table the reader can open. */
export interface ChartData {
  columns: string[];
  rows: (string | number)[][];
  /** Said under the table (e.g. that only some rows are listed). */
  note?: string;
}

interface ChartFrameProps {
  title: string;
  help?: ReactNode;
  /** Controls above the plot (measure menus). */
  controls?: ReactNode;
  /** The key to the marks, under the plot. */
  legend?: ReactNode;
  data: ChartData | null;
  children: ReactNode;
}

/** A chart card: title and help, save buttons, the plot, its key, and a data table the keyboard can open. */
export function ChartFrame({ title, help, controls, legend, data, children }: ChartFrameProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <figure className={s.card} data-chart="">
      <div className={s.head}>
        <figcaption className={s.caption}>
          <span className={s.chartTitle}>{title}</span>
          {help && <span className={s.help}>{help}</span>}
        </figcaption>
        <span className={s.actions}>
          {data && (
            <Button
              variant="ghost"
              size="sm"
              icon={<Table2 size={13} strokeWidth={1.75} />}
              aria-expanded={open}
              aria-controls={id}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? "Hide data" : "Show data"}
            </Button>
          )}
          <ChartActions title={title} />
        </span>
      </div>
      {controls}
      {children}
      {legend}
      {data && open && <DataTable id={id} title={title} data={data} />}
    </figure>
  );
}

function DataTable({ id, title, data }: { id: string; title: string; data: ChartData }) {
  return (
    <div id={id} className={s.data}>
      <div className={ct.scroll}>
        <table className={ct.table}>
          <caption className="visually-hidden">{title}: the numbers drawn</caption>
          <thead>
            <tr>
              {data.columns.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, k) => (
                  <td key={k} className={typeof v === "number" ? ct.r : undefined}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.note && <p className={s.help}>{data.note}</p>}
    </div>
  );
}
