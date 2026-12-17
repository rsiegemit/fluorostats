import { Check, Copy } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button } from "@/components";
import { useCopy } from "@/lib/useCopy";
import { copyFailedInstead } from "@/lib/hostCopy";
import s from "./AnalyzePanel.module.css";

/** The methods paragraph for the current settings, with a copy button. */
export function MethodsNote({ text }: { text: string }) {
  const { copy, copied, failed, label } = useCopy();
  return (
    <div className={s.methods}>
      <p className={s.methodsText}>{text}</p>
      <div className={s.methodsFoot}>
        <Button
          size="sm"
          icon={copied ? <Check {...ICON} aria-hidden="true" /> : <Copy {...ICON} aria-hidden="true" />}
          onClick={() => void copy(text)}
        >
          {label("Copy methods")}
        </Button>
        {failed && <span className={s.copyFail}>{copyFailedInstead()}</span>}
      </div>
    </div>
  );
}
