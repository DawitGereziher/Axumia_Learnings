import {
  canPublish,
  checkCurriculumOrder,
  courseReadiness,
  courseSlug,
  lessonHasContent,
  lessonPositions,
  normaliseList,
  normaliseTags,
  ReadinessCourse,
  ReadinessLesson,
} from './course-rules';

const lesson = (over: Partial<ReadinessLesson> = {}): ReadinessLesson => ({
  id: 'l1',
  title: 'Intro',
  section_id: 's1',
  content_type: 'text',
  is_published: true,
  description: 'Read this',
  trackKinds: [],
  ...over,
});

const course = (over: Partial<ReadinessCourse> = {}): ReadinessCourse => ({
  title: 'Spoken Amharic',
  description: 'x'.repeat(120),
  category_id: 'cat',
  thumbnail: 'thumbnail/u/t.jpg',
  price: 0,
  learning_objectives: ['Greet people'],
  sections: [{ id: 's1', title: 'Start' }],
  lessons: [lesson()],
  instructorApproved: true,
  ...over,
});

const failing = (c: ReadinessCourse) =>
  courseReadiness(c)
    .filter((i) => !i.ok)
    .map((i) => `${i.key}${i.required ? '!' : ''}`);

describe('courseSlug', () => {
  it('keeps Latin letters and digits', () => {
    expect(courseSlug('Python 3 for Beginners!', 'abc123')).toBe(
      'python-3-for-beginners-abc123',
    );
  });
  it('drops accents', () => {
    expect(courseSlug('Café Français', 'x1')).toBe('cafe-francais-x1');
  });
  it('gives an Amharic title a working link', () => {
    expect(courseSlug('የአማርኛ ሰዋሰው', 'k3x9a1')).toBe('course-k3x9a1');
  });
  it('keeps the Latin part of a mixed title', () => {
    expect(courseSlug('Excel በአማርኛ', 'q')).toBe('excel-q');
  });
  it('limits the length without a trailing dash', () => {
    const slug = courseSlug(`${'a'.repeat(79)} b ${'c'.repeat(50)}`, 'z');
    expect(slug.endsWith('-z')).toBe(true);
    expect(slug).not.toMatch(/--/);
    expect(slug.length).toBeLessThanOrEqual(83);
  });
});

describe('normaliseTags and normaliseList', () => {
  it('lower-cases, trims and removes duplicates', () => {
    expect(
      normaliseTags([' Python ', 'python', 'WEB  dev', '', 'ሂሳብ']),
    ).toEqual(['python', 'web dev', 'ሂሳብ']);
  });
  it('keeps at most ten tags', () => {
    expect(
      normaliseTags(Array.from({ length: 15 }, (_, i) => `t${i}`)),
    ).toHaveLength(10);
  });
  it('drops empty lines', () => {
    expect(normaliseList([' a ', '', '  ', 'b'])).toEqual(['a', 'b']);
  });
});

describe('lessonHasContent', () => {
  it('needs the video for video lessons', () => {
    expect(lessonHasContent(lesson({ content_type: 'youtube' }))).toBe(false);
    expect(
      lessonHasContent(
        lesson({ content_type: 'youtube', youtube_video_id: 'enc' }),
      ),
    ).toBe(true);
    expect(
      lessonHasContent(lesson({ content_type: 'video', video_key: 'v' })),
    ).toBe(true);
  });
  it('needs text for reading lessons and a file or link for PDFs', () => {
    expect(lessonHasContent(lesson({ description: '  ' }))).toBe(false);
    expect(lessonHasContent(lesson({ content_type: 'pdf' }))).toBe(false);
    expect(
      lessonHasContent(
        lesson({ content_type: 'pdf', external_url: 'pdf/u/a.pdf' }),
      ),
    ).toBe(true);
  });
});

describe('courseReadiness', () => {
  it('passes a complete course', () => {
    expect(failing(course())).toEqual([]);
    expect(canPublish(courseReadiness(course()))).toBe(true);
  });

  it('blocks a course without a description, category or visible lesson', () => {
    const c = course({
      description: ' ',
      category_id: null,
      lessons: [lesson({ is_published: false })],
    });
    expect(failing(c)).toEqual(
      expect.arrayContaining(['description!', 'category!', 'lessons!']),
    );
    expect(canPublish(courseReadiness(c))).toBe(false);
  });

  it('names video lessons without captions and lessons without content', () => {
    const c = course({
      lessons: [
        lesson({
          id: 'v',
          title: 'Video',
          content_type: 'youtube',
          youtube_video_id: 'e',
        }),
        lesson({ id: 'e', title: 'Empty', content_type: 'pdf' }),
        lesson({
          id: 'h',
          title: 'Hidden',
          content_type: 'youtube',
          is_published: false,
        }),
      ],
    });
    const items = courseReadiness(c);
    expect(items.find((i) => i.key === 'mediaAlternatives')?.lessons).toEqual([
      { lesson_id: 'v', title: 'Video', needs: 'captions' },
    ]);
    expect(items.find((i) => i.key === 'lessonContent')?.lessons).toEqual([
      { lesson_id: 'e', title: 'Empty' },
    ]);
  });

  it('accepts captions on a video', () => {
    const c = course({
      lessons: [
        lesson({
          content_type: 'youtube',
          youtube_video_id: 'e',
          trackKinds: ['captions'],
        }),
      ],
    });
    expect(failing(c)).toEqual([]);
  });

  it('only advises on thumbnail, objectives, length, free preview and empty sections', () => {
    const c = course({
      thumbnail: null,
      learning_objectives: [],
      description: 'Short',
      price: 500,
      sections: [
        { id: 's1', title: 'Start' },
        { id: 's2', title: 'Empty' },
      ],
    });
    expect(failing(c).sort()).toEqual(
      [
        'descriptionLength',
        'emptySections',
        'freePreview',
        'objectives',
        'thumbnail',
      ].sort(),
    );
    expect(canPublish(courseReadiness(c))).toBe(true);
    expect(
      courseReadiness(c).find((i) => i.key === 'emptySections')?.sections,
    ).toEqual([{ section_id: 's2', title: 'Empty' }]);
  });

  it('blocks an instructor who is not approved', () => {
    expect(failing(course({ instructorApproved: false }))).toEqual([
      'instructorApproved!',
    ]);
  });
});

describe('checkCurriculumOrder', () => {
  const existing = { sections: ['a', 'b'], lessons: ['1', '2', '3'] };
  const ok = {
    sections: ['b', 'a'],
    lessons: [
      { id: '3', section_id: 'b' },
      { id: '1', section_id: null },
      { id: '2', section_id: 'a' },
    ],
  };
  it('accepts every section and lesson once', () => {
    expect(checkCurriculumOrder(existing, ok)).toBeNull();
  });
  it('refuses a missing, repeated or foreign item', () => {
    expect(checkCurriculumOrder(existing, { ...ok, sections: ['a'] })).toMatch(
      /section/,
    );
    expect(
      checkCurriculumOrder(existing, { ...ok, sections: ['a', 'a'] }),
    ).toMatch(/section/);
    expect(
      checkCurriculumOrder(existing, {
        ...ok,
        lessons: ok.lessons.slice(0, 2),
      }),
    ).toMatch(/lesson/);
    expect(
      checkCurriculumOrder(existing, {
        ...ok,
        lessons: [...ok.lessons.slice(0, 2), { id: '2', section_id: 'zzz' }],
      }),
    ).toMatch(/not part/);
  });
});

describe('lessonPositions', () => {
  it('numbers lessons across the course: sections in order, then lessons outside one', () => {
    const p = lessonPositions(
      ['b', 'a'],
      [
        { id: 'root', section_id: null },
        { id: 'a1', section_id: 'a' },
        { id: 'b1', section_id: 'b' },
        { id: 'a2', section_id: 'a' },
        { id: 'b2', section_id: 'b' },
      ],
    );
    const order = [...p.entries()]
      .sort((x, y) => x[1].position - y[1].position)
      .map(([id]) => id);
    expect(order).toEqual(['b1', 'b2', 'a1', 'a2', 'root']);
  });
  it('puts a lesson in an unknown section with the ones outside a section', () => {
    const p = lessonPositions(
      ['a'],
      [
        { id: 'x', section_id: 'gone' },
        { id: 'a1', section_id: 'a' },
      ],
    );
    expect(p.get('a1')?.position).toBe(1);
    expect(p.get('x')?.position).toBe(2);
  });
});
