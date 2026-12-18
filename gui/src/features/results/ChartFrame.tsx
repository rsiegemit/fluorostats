import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { TableScroll } from "./TableScroll";
import { Download, Table2 } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button } from "@/components";
import { composeSvg, savePng, saveSvg, type ChartSource } from "@/lib/chartExport";
import s from "./charts.module.css";
import ct from "./ContrastsTable.module.css";
import { useTallied } from "./chartTally";
import { inRun, useRunSaveName } from "./runSaveName";

/** The chart's SVG: the first drawing with an image role inside the nearest chart frame (`data-chart`). */
const chartSvg = (e: MouseEvent<HTMLElement>) => e.currentTarget.closest("[data-chart]")?.querySelector<SVGSVGElement>("svg[role='img']") ?? null;

/** Every small multiple of the set the button sits in (`data-chart-set`), as one drawing laid out as on screen. */
function setSource(e: MouseEvent<HTMLElement>): ChartSource | null {
  const panels = [...(e.currentTarget.closest("[data-chart-set]")?.querySelectorAll<HTMLElement>("[data-multiple]") ?? [])];
  const parts = panels.flatMap((p) => {
    const svg = p.querySelector<SVGSVGElement>("svg[role='img']");
    return svg ? [{ svg, label: p.dataset.multiple ?? "" }] : [];
  });
  return parts.length ? composeSvg(parts) : null;
}

/** Save buttons for the chart they sit in (any element marked `data-chart`), or with `set` for the whole set of small multiples: SVG as drawn, or PNG at twice the size. */
export function ChartActions({ title, set = false }: { title: string; set?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  // saved under the run's name too, as its tables and figure files are (r14 desktop L12)
  const file = inRun(useRunSaveName(), title);
  const run = (e: MouseEvent<HTMLButtonElement>, save: (svg: SVGSVGElement | ChartSource) => void | Promise<void>) => {
    const svg = set ? setSource(e) : chartSvg(e);
    setError(null);
    if (!svg) return setError("Nothing to save yet.");
    Promise.resolve(save(svg)).catch((err: unknown) => setError(`Could not save: ${err instanceof Error ? err.message : String(err)}.`));
  };
  return (
    <span className={s.actions}>
      <Button variant="quiet" size="sm" icon={<Download {...ICON} />} aria-label={`Save ${title} as SVG`} onClick={(e) => run(e, (svg) => saveSvg(svg, file))}>
        SVG
      </Button>
      <Button variant="quiet" size="sm" icon={<Download {...ICON} />} aria-label={`Save ${title} as PNG`} onClick={(e) => run(e, (svg) => savePng(svg, file))}>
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
  /** The title is said by a control beside it (a measure menu): kept for the saved files and screen readers, not shown twice. */
  titleShown?: boolean;
  help?: ReactNode;
  /** Controls above the plot (measure menus). */
  controls?: ReactNode;
  /** The key to the marks, under the plot. */
  legend?: ReactNode;
  data: ChartData | null;
  children: ReactNode;
}

/** A chart card: title and help, save buttons, the plot, its key, and a data table the keyboard can open. */
export function ChartFrame({ title, titleShown = true, help, controls, legend, data, children }: ChartFrameProps) {
  useTallied(title);
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <figure className={s.card} data-chart="">
      <div className={s.head}>
        <figcaption className={s.caption}>
          <span className={titleShown ? s.chartTitle : "visually-hidden"}>{title}</span>
          {help && <span className={s.help}>{help}</span>}
        </figcaption>
        <span className={s.actions}>
          {data && (
            <Button
              variant="quiet"
              size="sm"
              icon={<Table2 {...ICON} />}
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
      <TableScroll label={`${title}: the numbers drawn`}>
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
      </TableScroll>
      {data.note && <p className={s.help}>{data.note}</p>}
    </div>
  );
}
