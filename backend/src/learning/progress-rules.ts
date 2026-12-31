/**
 * Plausibility limits for watch progress (phase 4, L-07).
 *
 * The client reports total seconds watched. The server only accepts growth that real time can
 * explain: the time since the last accepted heartbeat (capped, so a paused tab does not bank
 * credit) times the fastest playback speed, plus a little slack for clock jitter.
 */
export const PROGRESS_RULES = {
  /** Fastest playback speed the players offer. */
  MAX_PLAYBACK_RATE: 2,
  /** Longest gap between heartbeats that still earns credit. */
  MAX_CREDITED_GAP_S: 120,
  /** Allowance for timer jitter and network delay. */
  SLACK_S: 15,
  /** Most a first heartbeat can claim (players send one about every 10 s). */
  FIRST_HEARTBEAT_MAX_S: 30,
  /** Heartbeats closer together than this are ignored. */
  MIN_INTERVAL_MS: 9000,
  /** Share of a video that must be watched to complete it. */
  COMPLETE_AT_PCT: 80,
} as const;

export interface ProgressDecision {
  /** Seconds to store (never lower than before). */
  watched: number;
  /** Seconds reported that real time could not explain. */
  rejected: number;
}

export function acceptWatchTime(input: {
  previousWatched: number;
  reported: number;
  lastHeartbeatAt: Date | null;
  now: Date;
  durationS: number | null;
}): ProgressDecision {
  const previous = Math.max(0, Math.floor(input.previousWatched));
  let reported = Math.max(0, Math.floor(input.reported));
  if (input.durationS && input.durationS > 0) {
    reported = Math.min(reported, input.durationS);
  }
  if (reported <= previous) return { watched: previous, rejected: 0 };

  const allowance = input.lastHeartbeatAt
    ? Math.min(
        Math.max(
          0,
          (input.now.getTime() - input.lastHeartbeatAt.getTime()) / 1000,
        ),
        PROGRESS_RULES.MAX_CREDITED_GAP_S,
      ) *
        PROGRESS_RULES.MAX_PLAYBACK_RATE +
      PROGRESS_RULES.SLACK_S
    : PROGRESS_RULES.FIRST_HEARTBEAT_MAX_S;

  const gain = reported - previous;
  const accepted = Math.min(gain, Math.floor(allowance));
  return { watched: previous + accepted, rejected: gain - accepted };
}

export function watchPercent(
  watched: number,
  durationS: number | null,
  fallbackTotal?: number,
): number {
  const total =
    durationS && durationS > 0
      ? durationS
      : fallbackTotal && fallbackTotal > 0
        ? fallbackTotal
        : 0;
  if (!total) return 0;
  return Math.min(100, Math.floor((Math.min(watched, total) / total) * 100));
}
