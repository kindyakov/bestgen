"use client";

import type { ChatQuestion } from "@bestgen/workerdeck/chat";
import { Checkbox, CheckboxGroup, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { Textarea } from "@ui-sdk/react/textarea";
import { Check, MessageCircleQuestion } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { apiRequest } from "@/shared/api/request";
import { ActionButton } from "@/shared/ui/action-button";
import {
  clearQuestionDraft,
  readQuestionDraft,
  saveQuestionDraft,
  type QuestionDraft,
} from "./question-drafts";

const custom = "custom";
const optionValue = (label: string) => `option:${label}`;
const optionClass =
  "flex cursor-pointer items-start gap-2 rounded-md border border-edge bg-panel p-2 text-sm has-data-checked:border-focus has-data-focus-visible:outline-2 has-data-focus-visible:outline-focus";
const controlClass =
  "mt-0.5 flex size-4 shrink-0 items-center justify-center border border-subtle text-focus";

type Question = ChatQuestion["questions"][number];
const emptyDraft: QuestionDraft = { selected: [], text: "" };

function QuestionFields({
  question,
  draft,
  disabled,
  onChange,
}: {
  question: Question;
  draft: QuestionDraft;
  disabled: boolean;
  onChange: (draft: QuestionDraft) => void;
}) {
  const label = useId();
  const options = [
    ...question.options.map((option) => ({ ...option, value: optionValue(option.label) })),
    { label: "Свой ответ", description: undefined, value: custom },
  ];
  return (
    <div className="space-y-2">
      {question.header && <p className="text-xs font-medium text-subtle">{question.header}</p>}
      <p id={label} className="text-sm font-medium">
        {question.question}
      </p>
      {question.options.length > 0 &&
        (question.multiSelect ? (
          <CheckboxGroup
            aria-labelledby={label}
            className="grid gap-1"
            disabled={disabled}
            value={draft.selected}
            onValueChange={(selected) => onChange({ ...draft, selected })}
          >
            {options.map(({ value, label, description }) => (
              <label key={value} className={optionClass}>
                <Checkbox value={value} className={`${controlClass} rounded`}>
                  <CheckboxIndicator>
                    <Check aria-hidden="true" className="size-3" />
                  </CheckboxIndicator>
                </Checkbox>
                <span>
                  {label}
                  {description && <span className="block text-xs text-subtle">{description}</span>}
                </span>
              </label>
            ))}
          </CheckboxGroup>
        ) : (
          <RadioGroup
            aria-labelledby={label}
            className="grid gap-1"
            disabled={disabled}
            value={draft.selected[0] ?? ""}
            onValueChange={(selected) =>
              onChange({ ...draft, selected: selected ? [selected] : [] })
            }
          >
            {options.map(({ value, label, description }) => (
              <label key={value} className={optionClass}>
                <Radio value={value} className={`${controlClass} rounded-full`}>
                  <RadioIndicator className="size-2 rounded-full bg-focus" />
                </Radio>
                <span>
                  {label}
                  {description && <span className="block text-xs text-subtle">{description}</span>}
                </span>
              </label>
            ))}
          </RadioGroup>
        ))}
      {(!question.options.length || draft.selected.includes(custom)) && (
        <Field disabled={disabled} className="grid gap-1">
          <FieldLabel className="text-xs font-medium">Ваш ответ</FieldLabel>
          <Textarea
            aria-describedby={label}
            value={draft.text}
            onValueChange={(text) => onChange({ ...draft, text })}
            rows={2}
            className="w-full rounded-md border border-edge bg-panel px-2.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-focus"
          />
        </Field>
      )}
    </div>
  );
}

export function QuestionPrompt({
  question,
  path,
  disabled,
  onResolved,
}: {
  question: ChatQuestion;
  path: string;
  disabled?: boolean;
  onResolved: () => void;
}) {
  const [drafts, setDrafts] = useState(() => readQuestionDraft(path, question.id));
  const [submitting, setSubmitting] = useState<"reply" | "dismiss">();
  const sent = useRef(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const locked = Boolean(disabled || expired || submitting);
  const title = useId();

  useEffect(() => {
    if (question.expiresAt === undefined) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, question.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [question.expiresAt]);

  const answers = question.questions.map((item, index) => {
    const draft = drafts[index] ?? emptyDraft;
    const selected = item.options.length ? draft.selected : [custom];
    return selected.map((value) =>
      value === custom ? draft.text.trim() : value.slice("option:".length),
    );
  });
  const complete = answers.every((answer) => answer.length > 0 && answer.every(Boolean));

  async function submit(action: "reply" | "dismiss") {
    if (locked || sent.current) return;
    if (question.expiresAt !== undefined && question.expiresAt <= Date.now()) {
      setExpired(true);
      return;
    }
    sent.current = true;
    setSubmitting(action);
    setError("");
    try {
      await apiRequest(`${path}/question`, "POST", {
        requestId: question.id,
        ...(action === "reply" && { answers }),
      });
      clearQuestionDraft(path, question.id);
      onResolved();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Не удалось ответить Codex.");
      sent.current = false;
      setSubmitting(undefined);
    }
  }

  return (
    <section
      aria-labelledby={title}
      className="grid gap-2 rounded-lg border border-edge bg-raised p-3"
    >
      <h3 id={title} className="flex items-center gap-2 text-sm font-semibold">
        <MessageCircleQuestion aria-hidden="true" className="size-4 text-focus" /> Codex ждёт ответа
      </h3>
      <div className="grid max-h-[34vh] gap-3 overflow-auto px-0.5 py-1">
        {question.questions.map((item, index) => (
          <QuestionFields
            key={item.question}
            question={item}
            draft={drafts[index] ?? emptyDraft}
            disabled={locked}
            onChange={(draft) => setDrafts(saveQuestionDraft(path, question, index, draft))}
          />
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {expired && (
        <p role="status" className="text-sm text-subtle">
          Время для ответа истекло.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <ActionButton
          intent="primary"
          disabled={locked || !complete}
          data-agent-confirm="Отправляет уточнение в текущий запрос Codex"
          onClick={() => void submit("reply")}
        >
          {submitting === "reply" ? "Отправляем…" : "Отправить ответы"}
        </ActionButton>
        <ActionButton disabled={locked} onClick={() => void submit("dismiss")}>
          {submitting === "dismiss" ? "Пропускаем…" : "Пропустить вопросы"}
        </ActionButton>
      </div>
    </section>
  );
}
