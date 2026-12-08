"use client";

import { SCORE_RUBRIC } from "@/lib/format";

const SHORT_WORDS: Record<number, string> = {
  1: "Far below",
  2: "Below",
  3: "Meets",
  4: "Exceeds",
  5: "Consistently",
};

interface ScorePickerProps {
  idPrefix: string;
  label: string;
  description: string;
  value: number | null;
  disabled?: boolean;
  error?: string;
  onChange: (nextValue: number) => void;
}

export function ScorePicker({
  idPrefix,
  label,
  description,
  value,
  disabled = false,
  error,
  onChange,
}: ScorePickerProps) {
  return (
    <fieldset className="score-fieldset">
      <legend className="score-legend">{label}</legend>
      <p className="score-help">{description}</p>
      <div
        className="score-options"
        role="radiogroup"
        aria-label={label}
      >
        {SCORE_RUBRIC.map((item) => {
          const inputId = `${idPrefix}-${item.value}`;
          return (
            <div className="score-option" key={item.value}>
              <input
                id={inputId}
                type="radio"
                name={idPrefix}
                value={item.value}
                checked={value === item.value}
                disabled={disabled}
                aria-label={item.label}
                onChange={() => onChange(item.value)}
              />
              <label htmlFor={inputId} title={item.label}>
                <span className="score-num">{item.short}</span>
                <span className="score-word">{SHORT_WORDS[item.value]}</span>
              </label>
            </div>
          );
        })}
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
