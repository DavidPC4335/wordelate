import { Fragment } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { AppliedStep } from "../lib/game.js";

/** The player's sum as chips: green to add, pink to take away. Scrolls to the newest. */
export function Equation({
  start,
  steps,
  hint = "Add or subtract a word to begin",
  via = null,
}: {
  start: string;
  steps: readonly AppliedStep[];
  /** Shown when there are no steps yet. Null hides it. */
  hint?: string | null;
  /** The middle word once reached, and how many steps came before it. */
  via?: { word: string; at: number } | null;
}) {
  const ref = useRef<HTMLOListElement>(null);
  const count = steps.length;

  useEffect(() => {
    const list = ref.current;
    if (list) list.scrollLeft = list.scrollWidth;
  }, [count, via?.at]);

  return (
    <ol class="equation" ref={ref} aria-label="Your equation">
      <li class="chip chip-start">{start}</li>
      {steps.map((step, index) => (
        <Fragment key={`${step.op}${step.word}${index}`}>
          <li class={step.op === "+" ? "chip chip-add" : "chip chip-sub"}>
            <span class="chip-op" aria-label={step.op === "+" ? "plus" : "minus"}>
              {step.op === "+" ? "+" : "−"}
            </span>
            {step.word}
          </li>
          {via && index === via.at - 1 ? (
            <li class="chip chip-via" aria-label={`Reached ${via.word}`}>
              <span aria-hidden="true">✓</span>
              {via.word}
            </li>
          ) : null}
        </Fragment>
      ))}
      {count === 0 && hint ? <li class="chip chip-hint">{hint}</li> : null}
    </ol>
  );
}
