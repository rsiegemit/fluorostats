import { Check, Copy } from "lucide-react";
import { Button } from "@/components";
import { useCopy } from "@/lib/useCopy";
import s from "./AnalyzePanel.module.css";

/** The methods paragraph for the current settings, with a copy button. */
export function MethodsNote({ text }: { text: string }) {
  const { copy, copied, failed } = useCopy();
  return (
    <div className={s.methods}>
      <p className={s.methodsText}>{text}</p>
      <div className={s.methodsFoot}>
        <Button
          size="sm"
          icon={copied ? <Check size={13} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />}
          onClick={() => void copy(text)}
        >
          {copied ? "Copied" : "Copy methods"}
        </Button>
        {failed && <span className={s.copyFail}>The browser blocked copying. Select the text and copy it instead.</span>}
      </div>
    </div>
  );
}
