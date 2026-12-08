import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components";
import s from "./AnalyzePanel.module.css";

/** The methods paragraph for the current settings, with a copy button. */
export function MethodsNote({ text }: { text: string }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  useEffect(() => setCopied(null), [text]);
  useEffect(() => {
    if (copied !== "yes") return;
    const t = setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <div className={s.methods}>
      <p className={s.methodsText}>{text}</p>
      <div className={s.methodsFoot}>
        <Button size="sm" icon={copied === "yes" ? <Check size={13} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />} onClick={copy}>
          {copied === "yes" ? "Copied" : "Copy methods"}
        </Button>
        {copied === "failed" && <span className={s.copyFail}>The browser blocked copying. Select the text and copy it instead.</span>}
      </div>
    </div>
  );
}
