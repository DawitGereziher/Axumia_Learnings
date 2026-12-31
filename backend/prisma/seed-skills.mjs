#!/usr/bin/env node
// Loads the starting skills map (prisma/seed-data/skills-map.json) into the database: adds new
// skills and updates existing ones by slug; deletes nothing. Safe to run again.
//   DATABASE_URL=postgresql://... npm run skills:seed
// The same file can be sent to POST /api/skills/admin/import by a staff member instead.
import { readFile } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const rows = JSON.parse(
  await readFile(new URL('./seed-data/skills-map.json', import.meta.url), 'utf8'),
);
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const ids = new Map(
  (await prisma.skill.findMany({ select: { id: true, slug: true } })).map((s) => [s.slug, s.id]),
);
let created = 0;
let updated = 0;
for (const r of rows) {
  const data = {
    name: r.name,
    name_am: r.name_am ?? null,
    description: r.description ?? null,
    parent_id: r.parent_slug ? (ids.get(r.parent_slug) ?? null) : null,
    framework: r.framework ?? 'curriculum',
    subject: r.subject ?? null,
    grade: r.grade ?? null,
    position: r.position ?? 0,
  };
  if (r.parent_slug && !ids.has(r.parent_slug)) {
    throw new Error(`Parent ${r.parent_slug} must come before ${r.slug}`);
  }
  if (ids.has(r.slug)) {
    await prisma.skill.update({ where: { slug: r.slug }, data });
    updated++;
  } else {
    const row = await prisma.skill.create({ data: { slug: r.slug, ...data } });
    ids.set(r.slug, row.id);
    created++;
  }
}
console.log(`Skills map: ${created} added, ${updated} updated (${rows.length} in the file).`);

// The sample banks, each added once (matched by title) so practice and mock exams have
// questions from day one
const owner = await prisma.user.findFirst({ where: { role: 'admin' }, select: { id: true } });
for (const file of ['practice-grade9-maths.json', 'bank-grade12-maths-exam.json']) {
  const bank = JSON.parse(await readFile(new URL(`./seed-data/${file}`, import.meta.url), 'utf8'));
  const exists = await prisma.questionBank.findFirst({ where: { title: bank.title } });
  if (exists) {
    console.log(`Sample bank "${bank.title}" is already there.`);
    continue;
  }
  if (!owner) {
    console.log(`No admin account yet: the sample bank "${bank.title}" was not added.`);
    continue;
  }
  const { questions, ...meta } = bank;
  await prisma.questionBank.create({
    data: {
      ...meta,
      owner_user_id: owner.id,
      questions: {
        create: questions.map(({ skill_slug, ...q }, i) => ({
          ...q,
          options: q.type === 'true_false' ? ['True', 'False'] : (q.options ?? []),
          accepted_answers: q.accepted_answers ?? [],
          skill_id: ids.get(skill_slug) ?? null,
          position: i,
        })),
      },
    },
  });
  console.log(`Sample bank "${bank.title}": ${questions.length} questions added.`);
}

// Mock exam blueprints (phase C, docs/EXAMS.md), added or updated by slug. An exam stays a
// draft until its subject has published questions.
const blueprints = JSON.parse(
  await readFile(new URL('./seed-data/exam-blueprints.json', import.meta.url), 'utf8'),
);
for (const b of blueprints) {
  const sections = b.sections.map((x) => {
    const id = ids.get(x.skill_slug);
    if (!id) throw new Error(`Exam ${b.slug}: unknown skill ${x.skill_slug}`);
    return { skill_id: id, count: x.count };
  });
  const { slug, sections: _s, ...rest } = b;
  const existing = await prisma.examBlueprint.findUnique({ where: { slug } });
  if (existing) {
    // Keep an admin's choice of draft or published
    const { status: _status, ...keep } = rest;
    await prisma.examBlueprint.update({ where: { slug }, data: { ...keep, sections } });
  } else {
    await prisma.examBlueprint.create({ data: { slug, ...rest, sections } });
  }
}
console.log(`Exam blueprints: ${blueprints.length} in the file.`);
await prisma.$disconnect();
