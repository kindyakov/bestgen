import { useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import { Collapsible, CollapsibleTrigger, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { CodeXml, ChevronDown, ChevronUp, RotateCcw, Check, Copy, Play } from "lucide-react";
import { ActionButton } from "@/shared/ui/action-button";
import css from "./stand.module.css";

export function ExpressEditor({
  input,
  layout,
  expanded,
  editor,
  setEditor,
  setDraft,
  reset,
  apply,
}: {
  input: string;
  layout: boolean;
  expanded: boolean;
  editor: boolean;
  setEditor: (v: boolean) => void;
  setDraft: (s: string) => void;
  reset: () => void;
  apply: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Collapsible className={css.code} open={editor} onOpenChange={setEditor} inert={expanded}>
      <div className={css.codebar}>
        <CollapsibleTrigger data-editor-toggle="">
          <CodeXml size={17} />
          A2UI Express {layout ? "· Компонент" : "· Карточка"}{" "}
          {editor ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </CollapsibleTrigger>
        <Button
          className={css.tool}
          title="Скопировать код"
          aria-label="Скопировать код"
          onClick={async () => {
            await navigator.clipboard.writeText(input);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </Button>
      </div>
      <CollapsiblePanel className={css.drawer}>
        <div className={css.editor}>
          <Textarea
            id="source"
            aria-label="Описание A2UI"
            spellCheck={false}
            value={input}
            onValueChange={setDraft}
          />
          <div className={css.editorActions}>
            <ActionButton intent="primary" aria-label="Проверить описание" onClick={apply}>
              <Play size={14} />
              {layout ? "Показать" : "Показать карточку"}
            </ActionButton>
            <ActionButton intent="quiet" onClick={reset}>
              <RotateCcw size={14} />
              Сбросить
            </ActionButton>
          </div>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
