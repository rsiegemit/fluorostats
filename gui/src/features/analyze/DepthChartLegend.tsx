import s from "./Results.module.css";

/** A line swatch's height (px); the line runs through its middle. */
const SWATCH_H = 6;

/** A short line in a series' style: the key to a measured or fitted curve. */
export function LineSwatch({ width, series, hidden }: { width: number; series: "measured" | "fit"; hidden?: boolean }) {
  return (
    <svg width={width} height={SWATCH_H} aria-hidden={hidden ? "true" : undefined}>
      <line x1="1" x2={width - 1} y1={SWATCH_H / 2} y2={SWATCH_H / 2} className={series === "fit" ? s.fitLine : s.measuredLine} />
    </svg>
  );
}

/** Above the depth chart: which line is which, and what the y axis is (`unit`). */
export function DepthChartLegend({ hasFit, unit }: { hasFit: boolean; unit: string }) {
  return (
    <div className={s.legendRow} aria-hidden="true">
      <span className={s.key}>
        <LineSwatch width={16} series="measured" />
        Measured
      </span>
      {hasFit && (
        <span className={s.key}>
          <LineSwatch width={16} series="fit" />
          Exponential fit
        </span>
      )}
      <span className={s.yUnit}>{unit}</span>
    </div>
  );
}
