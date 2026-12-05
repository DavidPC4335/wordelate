import type { PackState } from "../lib/game-loader.js";

/** The vocabulary or the puzzle list could not be fetched. */
export function LoadFailedNotice({
  puzzleError,
  packState,
  onRetry,
}: {
  puzzleError: string | null;
  packState: PackState;
  onRetry: () => void;
}) {
  return (
    <main class="notice-wrap">
      <section class="notice" role="alert">
        <h2>Couldn’t open the game</h2>
        {puzzleError ? <p>{puzzleError}</p> : null}
        {packState.status === "error" ? <p>{packState.message}</p> : null}
        <button type="button" class="btn btn-go" onClick={onRetry}>
          Try again
        </button>
      </section>
    </main>
  );
}

/** The vocabulary is still downloading, or the puzzle list has not arrived. */
export function LoadingNotice({ packState }: { packState: PackState }) {
  const progress = packState.status === "loading" ? packState.progress : null;
  const ratio = progress?.ratio;
  const percent = ratio == null ? null : Math.round(ratio * 100);
  return (
    <main class="notice-wrap">
      <section class="notice" aria-busy="true">
        <h2>{progress?.label ?? "Opening the vocabulary"}</h2>
        <div class="meter-track load-track">
          <div
            class={ratio == null ? "meter-fill indeterminate" : "meter-fill"}
            style={{ width: ratio == null ? "40%" : `${Math.round(ratio * 100)}%` }}
          />
        </div>
        <p>{percent == null ? "Warming up the words…" : `${percent}%`}</p>
      </section>
    </main>
  );
}

/** A saved game whose moves no longer replay. */
export function ReplayFailedNotice({ message, onReset }: { message: string; onReset: () => void }) {
  return (
    <main class="notice-wrap">
      <section class="notice" role="alert">
        <h2>This saved game can’t be replayed</h2>
        <p>{message}</p>
        <button type="button" class="btn btn-go" onClick={onReset}>
          Reset puzzle
        </button>
      </section>
    </main>
  );
}
