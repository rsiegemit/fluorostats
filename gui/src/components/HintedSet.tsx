import { useRef, type ReactNode } from "react";
import { Hint, useFieldDescription } from "./Field";
import s from "./SettingsForm.module.css";

/** A group of controls under a legend; its help is a hint on the legend, not a line under the group. */
export function HintedSet({ label, help, aside, children }: { label: string; help?: string; aside?: string; children: ReactNode }) {
  const legend = useRef<HTMLLegendElement>(null);
  return (
    <Hint help={help} label={label} anchor={legend}>
      {(hover) => (
        <DescribedSet>
          <legend ref={legend} className={s.legend} {...hover}>
            {label}
            {aside && (
              <span className={s.aside} aria-hidden="true">
                {aside}
              </span>
            )}
          </legend>
          {children}
        </DescribedSet>
      )}
    </Hint>
  );
}

function DescribedSet({ children }: { children: ReactNode }) {
  return (
    <fieldset className={s.checks} aria-describedby={useFieldDescription()}>
      {children}
    </fieldset>
  );
}

