/** "People who took this also took" scores from co-enrolment counts. */
export function alsoTaken(
  mine: string[],
  pairs: { course_id: string; others: string[] }[],
  limit: number,
): { course_id: string; score: number }[] {
  const owned = new Set(mine);
  const score = new Map<string, number>();
  for (const p of pairs) {
    if (!owned.has(p.course_id)) continue;
    for (const other of p.others) {
      if (owned.has(other)) continue;
      score.set(other, (score.get(other) ?? 0) + 1);
    }
  }
  return [...score.entries()]
    .map(([course_id, s]) => ({ course_id, score: s }))
    .sort((a, b) => b.score - a.score || a.course_id.localeCompare(b.course_id))
    .slice(0, limit);
}

/** A learner is at risk on a course when they started but have done nothing in it for a while. */
export function atRisk(
  r: {
    created_at: Date;
    completed_at: Date | null;
    access_revoked_at: Date | null;
    completion_pct: number;
    last_activity: Date | null;
  },
  now: Date,
  quietDays = 7,
  giveUpDays = 45,
): boolean {
  if (r.completed_at || r.access_revoked_at || r.completion_pct >= 95) {
    return false;
  }
  const last = r.last_activity ?? r.created_at;
  const quiet = (now.getTime() - last.getTime()) / 86_400_000;
  return quiet >= quietDays && quiet <= giveUpDays;
}
