import { useEffect, useRef, useState } from "preact/hooks";
import { isLinked, logout, syncAccount, useAccount } from "../lib/account-store.js";
import { ago, navigate } from "../lib/route.js";
import { Avatar, AppLink, GoogleButton } from "./account-bits.js";
import { DiceIcon, StarIcon, FlameIcon, SyncIcon, UserIcon } from "./icons.js";

/** Small square button beside a playtest box that fills it with a random word. */
function RandomButton({ label, onPick, disabled }: { label: string; onPick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      class="dice-btn"
      aria-label={`Random ${label} word`}
      title="Random word"
      disabled={disabled}
      onClick={onPick}
    >
      <DiceIcon size={18} />
    </button>
  );
}

/**
 * Scores save to the account on their own. The button only appears when this device holds a lot
 * of scores that have not been merged yet, or when the last try failed.
 */
export function SyncControl() {
  const account = useAccount();
  const busy = account.sync.phase === "syncing";
  const failed = account.sync.phase === "error";
  const linked = isLinked(account.account);
  let status: string;
  if (busy) status = "Saving…";
  else if (failed) status = account.sync.message ?? "Could not save. Try again.";
  else if (account.needsConfirm) {
    status = `This device has ${account.localCount} scores to add to your account.`;
  } else if (account.sync.at !== null && linked) status = `Saved to your account ${ago(account.sync.at)}`;
  else status = "Your scores save to your account automatically.";
  const showButton = account.needsConfirm || failed;
  return (
    <div class="sync">
      {showButton ? (
        <button type="button" class="btn btn-small" disabled={busy} onClick={() => void syncAccount()}>
          <SyncIcon size={18} class={busy ? "spin" : undefined} />
          <span>{failed ? "Try again" : "Sync local data with account"}</span>
        </button>
      ) : null}
      <p class={failed ? "sync-note sync-error" : "sync-note"} role="status">
        {status}
        {account.sync.phase === "done" && account.sync.message ? ` ${account.sync.message}` : ""}
      </p>
    </div>
  );
}

/** The small account menu in the header. Admin tools appear only when the server says this account is an admin. */
export function AccountButton({
  onPlayTest,
  onRandomWord,
  onAdmin,
}: {
  onPlayTest?: (start: string, goal: string, threshold: number, via?: string) => string | null;
  /** A random word from the vocabulary, other than these. Null while the vocabulary is loading. */
  onRandomWord?: (avoid: readonly string[]) => string | null;
  onAdmin?: () => void;
}) {
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (box.current && event.target instanceof Node && !box.current.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const [start, setStart] = useState("");
  const [goal, setGoal] = useState("");
  const [via, setVia] = useState("");
  const [threshold, setThreshold] = useState("75");
  const [playError, setPlayError] = useState<string | null>(null);
  const profile = account.account?.profile ?? null;
  const stats = account.stats;
  const staff = Boolean(onPlayTest && onAdmin);

  /** Fill one box with a random word that differs from what is in the other two. */
  function pick(set: (word: string) => void, current: string) {
    if (!onRandomWord) return;
    const others = [start, via, goal].filter((word) => word !== current);
    const word = onRandomWord(others);
    if (word) set(word);
    else setPlayError("The word list is still loading.");
  }
  return (
    <div class="account-wrap" ref={box}>
      <button
        type="button"
        class={profile ? "icon-btn account-btn account-btn-in" : "icon-btn account-btn"}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={profile ? `Account for ${profile.username}` : account.status === "loading" ? "Account" : "Log in"}
        title={profile ? profile.username : account.status === "loading" ? "Account" : "Log in"}
        onClick={() => setOpen((value) => !value)}
      >
        {profile ? <Avatar name={profile.username} picture={profile.picture} size={34} /> : <UserIcon size={20} />}
      </button>
      {open ? (
        <div class="popover" role="dialog" aria-label="Account">
          {profile && stats ? (
            <>
              <div class="pop-who">
                <Avatar name={profile.username} picture={profile.picture} size={44} />
                <div class="pop-who-text">
                  <strong>{profile.username}</strong>
                  <span>{profile.email}</span>
                </div>
              </div>
              <div class="pop-stats">
                <span class="pop-stat pop-stat-points">
                  <StarIcon size={16} />
                  {stats.totalPoints}
                </span>
                <span class="pop-stat pop-stat-streak">
                  <FlameIcon size={16} />
                  {stats.streak}
                </span>
                <span class="pop-stat-label">{stats.wins} {stats.wins === 1 ? "win" : "wins"}</span>
              </div>
              <SyncControl />
              {staff && onPlayTest ? (
                <form
                  class="admin-menu"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const message = onPlayTest(start, goal, Number(threshold), via);
                    setPlayError(message);
                    if (message === null) {
                      setStart("");
                      setGoal("");
                      setVia("");
                      setThreshold("75");
                      setOpen(false);
                    }
                  }}
                >
                  <h3 class="pop-title">Playtest</h3>
                  <p class="pop-text">Try any two words. Nothing is saved, and it stays off the board.</p>
                  <div class="field">
                    <label class="field-label" for="playtest-start">Start</label>
                    <div class="field-dice">
                      <input
                        id="playtest-start"
                        class="field-input"
                        value={start}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellcheck={false}
                        placeholder="paris"
                        onInput={(event) => setStart(event.currentTarget.value)}
                      />
                      <RandomButton label="start" onPick={() => pick(setStart, start)} disabled={!onRandomWord} />
                    </div>
                  </div>
                  <div class="field">
                    <label class="field-label" for="playtest-via">Middle word (optional)</label>
                    <div class="field-dice">
                      <input
                        id="playtest-via"
                        class="field-input"
                        value={via}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellcheck={false}
                        placeholder="tokyo"
                        onInput={(event) => setVia(event.currentTarget.value)}
                      />
                      <RandomButton label="middle word" onPick={() => pick(setVia, via)} disabled={!onRandomWord} />
                    </div>
                    <span class="field-hint">Land here first, then go on to the goal.</span>
                  </div>
                  <div class="field">
                    <label class="field-label" for="playtest-goal">Goal</label>
                    <div class="field-dice">
                      <input
                        id="playtest-goal"
                        class="field-input"
                        value={goal}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellcheck={false}
                        placeholder="sushi"
                        onInput={(event) => setGoal(event.currentTarget.value)}
                      />
                      <RandomButton label="goal" onPick={() => pick(setGoal, goal)} disabled={!onRandomWord} />
                    </div>
                  </div>
                  <label class="field">
                    <span class="field-label">Threshold</span>
                    <input
                      class="field-input"
                      inputMode="decimal"
                      value={threshold}
                      onInput={(event) => setThreshold(event.currentTarget.value)}
                    />
                    <span class="field-hint">A win at this closeness, as a percent. 75 is the usual bar.</span>
                  </label>
                  <button type="submit" class="btn btn-small btn-go" disabled={start.trim() === "" || goal.trim() === ""}>
                    Play
                  </button>
                  {playError ? (
                    <p class="move-error" role="alert">
                      {playError}
                    </p>
                  ) : null}
                </form>
              ) : null}
              <div class="pop-actions">
                {staff && onAdmin ? (
                  <button
                    type="button"
                    class="btn btn-small"
                    onClick={() => {
                      setOpen(false);
                      onAdmin();
                    }}
                  >
                    Admin
                  </button>
                ) : null}
                <button
                  type="button"
                  class="btn btn-small btn-ghost"
                  onClick={() => {
                    setOpen(false);
                    navigate("/account");
                  }}
                >
                  Account and friends
                </button>
                <button type="button" class="text-button" onClick={() => void logout().then(() => setOpen(false))}>
                  Log out
                </button>
              </div>
            </>
          ) : account.status === "loading" ? (
            <p class="pop-text">Checking your account…</p>
          ) : (
            <>
              <h3 class="pop-title">Save your scores</h3>
              <p class="pop-text">Log in to keep your points and streak on every device and compare scores with friends.</p>
              <GoogleButton />
            </>
          )}
          <div class="pop-legal-row">
            <a href="/home" class="pop-legal">About</a>
            <AppLink to="/privacy-policy" class="pop-legal">
              Privacy policy
            </AppLink>
          </div>
        </div>
      ) : null}
    </div>
  );
}
