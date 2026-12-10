import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { ArrowIcon, ClockIcon, FlameIcon, PlusIcon, StarIcon, UndoIcon } from "./icons.js";
import { Modal } from "./modal.js";
import { MAX_MOVES, TIME_BONUS_MAX } from "../lib/rules.js";

type Picture = {
  src: string;
  alt: string;
  /** A short line printed on the picture, so it makes sense on its own. */
  tag: string;
};

type Rule = { icon: ComponentChildren; tone: string; text: ComponentChildren };

type Page = {
  title: string;
  lead: string;
  /** One short extra line. Optional, so a page never says more than it needs to. */
  detail?: string;
  /** Each page shows a picture or a short list of rules. */
  picture?: Picture;
  rules?: readonly Rule[];
};

const PAGES: readonly Page[] = [
  {
    title: "Get from one word to the other",
    lead: "Every day there is a start word and a goal word. Build a word sum that lands on the goal.",
    detail: "Some days add a gold middle word. Land on it first, then carry on to the goal.",
    picture: {
      src: "/howto/step-1.png",
      alt: "The top bar shows paris, an arrow, and sushi. The graph below has a dot for each word.",
      tag: "Start → goal",
    },
  },
  {
    title: "Add and take away words",
    lead: "Type a word, then tap + to add its meaning or − to take it away.",
    detail: "The word under your sum shows where you landed. Here, paris − france + japan lands on kyoto.",
    picture: {
      src: "/howto/step-2.png",
      alt: "The sum reads paris minus france plus japan, and the word under it is kyoto.",
      tag: "paris − france + japan = kyoto",
    },
  },
  {
    title: "Land on the goal to win",
    lead: "You win when the word under your sum is the goal word.",
    detail: "The bar shows how close you are, from Ice cold to Burning.",
    picture: {
      src: "/howto/step-3.png",
      alt: "Adding food lands on sushi. The bar is full and says Got it.",
      tag: "+ food = sushi. Solved!",
    },
  },
  {
    title: "Moves and points",
    lead: "Fewer moves, and quick guesses, earn more points.",
    rules: [
      {
        icon: <PlusIcon size={18} />,
        tone: "add",
        text: (
          <>
            Each word you add or take away is <strong>one move</strong>. You have {MAX_MOVES}.
          </>
        ),
      },
      {
        icon: <UndoIcon size={18} />,
        tone: "undo",
        text: (
          <>
            <strong>Undo</strong> and <strong>Clear path</strong> are free, but moves you already made still count.
          </>
        ),
      },
      {
        icon: <StarIcon size={18} />,
        tone: "star",
        text: (
          <>
            <strong>Par</strong> is the fewest moves we found. Stuck? <strong>Give up</strong> shows one answer.
          </>
        ),
      },
      {
        icon: <ClockIcon size={18} />,
        tone: "time",
        text: (
          <>
            The clock starts when you press <strong>Begin</strong>. Quick guesses earn up to a <strong>+{TIME_BONUS_MAX} time bonus</strong>,
            from your average time per guess.
          </>
        ),
      },
      {
        icon: <FlameIcon size={18} />,
        tone: "flame",
        text: (
          <>
            A new puzzle every day at midnight Eastern. Solve daily to grow your <strong>streak</strong> and unlock new looks.
          </>
        ),
      },
    ],
  },
];

function Pager({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const last = index === PAGES.length - 1;
  const page = PAGES[index] ?? (PAGES[0] as Page);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "ArrowRight") setIndex((value) => Math.min(PAGES.length - 1, value + 1));
      if (event.key === "ArrowLeft") setIndex((value) => Math.max(0, value - 1));
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div class="howto">
      <p class="howto-step">
        Step {index + 1} of {PAGES.length}
      </p>
      {page.picture ? (
        <figure class="howto-figure">
          <img
            key={page.picture.src}
            class="howto-img"
            src={page.picture.src}
            alt={page.picture.alt}
            width={640}
            height={400}
            decoding="async"
          />
          <figcaption class="howto-tag">{page.picture.tag}</figcaption>
        </figure>
      ) : null}
      <div class="howto-copy" aria-live="polite">
        <h2 class="howto-title">{page.title}</h2>
        <p class="howto-lead">{page.lead}</p>
        {page.detail ? <p class="howto-detail">{page.detail}</p> : null}
      </div>
      {page.rules ? (
        <ul class="howto-rules">
          {page.rules.map((rule, n) => (
            <li key={n}>
              <span class={`howto-rule-icon howto-rule-${rule.tone}`} aria-hidden="true">
                {rule.icon}
              </span>
              <span>{rule.text}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div class="howto-dots" role="group" aria-label="Pages">
        {PAGES.map((item, n) => (
          <button
            type="button"
            key={item.title}
            class={n === index ? "dot dot-on" : "dot"}
            aria-label={`Go to step ${n + 1}`}
            aria-current={n === index ? "step" : undefined}
            onClick={() => setIndex(n)}
          />
        ))}
      </div>

      <div class="howto-actions">
        <button
          type="button"
          class="btn btn-ghost"
          onClick={() => setIndex((value) => Math.max(0, value - 1))}
          disabled={index === 0}
        >
          Back
        </button>
        {last ? (
          <button type="button" class="btn btn-go" onClick={onClose}>
            Let’s play!
          </button>
        ) : (
          <button type="button" class="btn btn-go" onClick={() => setIndex((value) => value + 1)}>
            Next
            <ArrowIcon size={20} />
          </button>
        )}
      </div>
      <p class="howto-credit">
        Word vectors are derived from ConceptNet Numberbatch 19.08 by the ConceptNet team, used under CC BY-SA 4.0.
      </p>
    </div>
  );
}

export function HowToPlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} label="How to play" variant="card">
      <Pager onClose={onClose} />
    </Modal>
  );
}
