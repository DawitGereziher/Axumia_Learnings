import {
  acceptWatchTime,
  watchPercent,
  PROGRESS_RULES,
} from './progress-rules';
import {
  CurriculumSnapshot,
  curriculumOrder,
  parseSnapshot,
  requiredLessonIds,
  snapshotHash,
} from './curriculum';

const t0 = new Date('2026-12-15T10:00:00Z');
const after = (s: number) => new Date(t0.getTime() + s * 1000);

describe('watch-time plausibility', () => {
  it('credits real time at up to double speed plus a little slack', () => {
    const d = acceptWatchTime({
      previousWatched: 100,
      reported: 200,
      lastHeartbeatAt: t0,
      now: after(30),
      durationS: 1000,
    });
    expect(d).toEqual({
      watched: 100 + 30 * 2 + PROGRESS_RULES.SLACK_S,
      rejected: 25,
    });
  });

  it('refuses a jump to the end of a video', () => {
    const d = acceptWatchTime({
      previousWatched: 0,
      reported: 3600,
      lastHeartbeatAt: null,
      now: t0,
      durationS: 3600,
    });
    expect(d.watched).toBe(PROGRESS_RULES.FIRST_HEARTBEAT_MAX_S);
    expect(d.rejected).toBe(3600 - PROGRESS_RULES.FIRST_HEARTBEAT_MAX_S);
  });

  it('does not credit a long pause beyond the cap', () => {
    const d = acceptWatchTime({
      previousWatched: 0,
      reported: 2000,
      lastHeartbeatAt: t0,
      now: after(3600),
      durationS: null,
    });
    expect(d.watched).toBe(
      PROGRESS_RULES.MAX_CREDITED_GAP_S * PROGRESS_RULES.MAX_PLAYBACK_RATE +
        PROGRESS_RULES.SLACK_S,
    );
  });

  it('never lowers progress and never goes past the duration', () => {
    expect(
      acceptWatchTime({
        previousWatched: 50,
        reported: 10,
        lastHeartbeatAt: t0,
        now: after(5),
        durationS: 60,
      }),
    ).toEqual({ watched: 50, rejected: 0 });
    expect(
      acceptWatchTime({
        previousWatched: 55,
        reported: 900,
        lastHeartbeatAt: t0,
        now: after(60),
        durationS: 60,
      }).watched,
    ).toBe(60);
  });

  it('works out the watched percentage', () => {
    expect(watchPercent(45, 60)).toBe(75);
    expect(watchPercent(500, 60)).toBe(100);
    expect(watchPercent(10, null)).toBe(0);
    expect(watchPercent(10, null, 40)).toBe(25);
  });
});

describe('curriculum', () => {
  const sections = [
    { id: 's2', title: 'Two', position: 2 },
    { id: 's1', title: 'One', position: 1 },
  ];
  const lesson = (id: string, section_id: string | null, position: number) => ({
    id,
    title: id,
    section_id,
    position,
    content_type: 'video',
    requires_progress: true,
    duration_s: 60,
    quiz_id: null,
    is_gating: false,
  });

  it('orders by section, then position, then lessons outside sections', () => {
    const ordered = curriculumOrder(sections, [
      lesson('loose', null, 0),
      lesson('b', 's2', 1),
      lesson('a2', 's1', 2),
      lesson('a1', 's1', 1),
    ]);
    expect(ordered.map((l) => l.id)).toEqual(['a1', 'a2', 'b', 'loose']);
  });

  it('hashes the same curriculum the same way whatever the row order', () => {
    const a: CurriculumSnapshot = {
      sections,
      lessons: [lesson('x', 's1', 1), lesson('y', 's2', 1)],
    };
    const b: CurriculumSnapshot = {
      sections: [...sections].reverse(),
      lessons: [lesson('y', 's2', 1), lesson('x', 's1', 1)],
    };
    expect(snapshotHash(a)).toBe(snapshotHash(b));
    expect(snapshotHash(a)).not.toBe(
      snapshotHash({
        ...a,
        lessons: [
          lesson('x', 's1', 1),
          { ...lesson('y', 's2', 1), is_gating: true },
        ],
      }),
    );
  });

  it('requires the pinned lessons that are still published', () => {
    const pinned: CurriculumSnapshot = {
      sections,
      lessons: [lesson('x', 's1', 1), lesson('gone', 's1', 2)],
    };
    expect(requiredLessonIds(pinned, ['x', 'new'])).toEqual(['x']);
    expect(requiredLessonIds(null, ['x', 'new'])).toEqual(['x', 'new']);
  });

  it('reads only well-formed snapshots', () => {
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot({ sections: 'x' })).toBeNull();
    expect(parseSnapshot({ sections: [], lessons: [] })).toEqual({
      sections: [],
      lessons: [],
    });
  });
});
