import { useEffect, useMemo, useState } from "preact/hooks";
import type { CosmeticId } from "../lib/rewards.js";
import type { ScoreEntry, StreakState } from "../lib/score.js";
import { currentRewardStats, readLook, readScores, readStreak, syncUnlocked, writeLook } from "../lib/storage.js";

/** Looks already earned, including ones earned before looks existed. */
function initialRewards(): { unlocked: CosmeticId[]; look: CosmeticId } {
  const { unlocked } = syncUnlocked(currentRewardStats(readScores(), readStreak()));
  return { unlocked, look: readLook(unlocked) };
}

/** This device's scores, streak and looks. */
export function useProgress(localVersion: number) {
  const [scoreLog, setScoreLog] = useState<ScoreEntry[]>(() => readScores());
  const [streakState, setStreakState] = useState<StreakState>(() => readStreak());
  const [rewards, setRewards] = useState(initialRewards);

  // A sync can add scores this device did not have. Read them back so the points and streak match.
  useEffect(() => {
    if (localVersion === 0) return;
    setScoreLog(readScores());
    setStreakState(readStreak());
    setRewards(initialRewards());
  }, [localVersion]);

  const rewardStats = useMemo(() => currentRewardStats(scoreLog, streakState), [scoreLog, streakState]);

  function equipLook(id: CosmeticId) {
    writeLook(id);
    setRewards((before) => ({ ...before, look: id }));
  }

  return { scoreLog, setScoreLog, streakState, setStreakState, rewards, setRewards, rewardStats, equipLook };
}

export type Progress = ReturnType<typeof useProgress>;
