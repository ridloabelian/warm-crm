import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { openDatabase } from '../src/server/db/connection.js';
import { seedSampleData } from '../src/server/db/sampleData.js';
import { parseCsv } from '../src/server/domain/backup.js';

const tempDirs: string[] = [];

function createTestEnv(withSample = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'warm-crm-test-'));
  tempDirs.push(dir);
  const dbPath = path.join(dir, 'test.db');
  const db = openDatabase(dbPath);
  if (withSample) {
    seedSampleData(db, '2026-11-24');
  }
  const app = createApp(db, { dbPath });
  return { dir, dbPath, db, app };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('API integration & full backup roundtrips', () => {
  it('seeds default intentional circles and updates circle cadence', async () => {
    const { db, app } = createTestEnv(false);
    try {
      const circlesRes = await app.request('/api/circles');
      expect(circlesRes.status).toBe(200);
      const { circles } = (await circlesRes.json()) as {
        circles: Array<{ id: string; name: string; cadenceDays: number }>;
      };
      expect(circles.map((c) => c.name)).toEqual([
        'Inner 5',
        'Close 15',
        'Extended 50',
        'Family'
      ]);

      const patchRes = await app.request('/api/circles/circle-inner-5', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cadenceDays: 10 })
      });
      expect(patchRes.status).toBe(200);
      const updated = (await patchRes.json()) as {
        circle: { cadenceDays: number };
      };
      expect(updated.circle.cadenceDays).toBe(10);
    } finally {
      db.close();
    }
  });

  it('toggles sample data cleanly while preserving user-created contacts', async () => {
    const { db, app } = createTestEnv(true);
    try {
      const createRes = await app.request('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Nadia Tan',
          circleId: 'circle-inner-5',
          city: 'Seattle',
          sharedInterests: ['hiking', 'tea'],
          referenceDate: '2026-11-24'
        })
      });
      expect(createRes.status).toBe(201);

      const offRes = await app.request('/api/sample-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false, referenceDate: '2026-11-24' })
      });
      expect(offRes.status).toBe(200);
      const offJson = (await offRes.json()) as {
        bootstrap: {
          people: Array<{ name: string }>;
          stats: { sampleDataEnabled: boolean };
        };
      };
      expect(offJson.bootstrap.stats.sampleDataEnabled).toBe(false);
      expect(offJson.bootstrap.people.map((p) => p.name)).toEqual(['Nadia Tan']);
    } finally {
      db.close();
    }
  });

  it('logs a quick catch-up via API and refreshes weekly ritual priorities', async () => {
    const { db, app } = createTestEnv(true);
    try {
      const beforeRitualRes = await app.request(
        '/api/ritual?date=2026-11-24'
      );
      const beforeRitual = (await beforeRitualRes.json()) as {
        items: Array<{ id: string; name: string }>;
        totalOverdueCount: number;
      };
      expect(beforeRitual.items).toHaveLength(3);
      expect(beforeRitual.totalOverdueCount).toBe(4);
      const topIds = beforeRitual.items.map((i) => i.id);
      expect(topIds).toContain('sample-arif-pratama');

      const logRes = await app.request('/api/quick-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: "Had dinner with Arif — he's moving apartments next month",
          referenceDate: '2026-11-24'
        })
      });
      expect(logRes.status).toBe(201);
      const logged = (await logRes.json()) as {
        person: { id: string; cadence: { isOverdue: boolean } };
      };
      expect(logged.person.id).toBe('sample-arif-pratama');
      expect(logged.person.cadence.isOverdue).toBe(false);

      const afterRitualRes = await app.request('/api/ritual?date=2026-11-24');
      const afterRitual = (await afterRitualRes.json()) as {
        items: Array<{ id: string }>;
        totalOverdueCount: number;
      };
      expect(afterRitual.totalOverdueCount).toBe(3);
      expect(afterRitual.items.map((i) => i.id)).not.toContain(
        'sample-arif-pratama'
      );
      expect(afterRitual.items.map((i) => i.id)).toContain(
        'sample-samira-patel'
      );
    } finally {
      db.close();
    }
  });

  it('roundtrips JSON backup losslessly into a fresh database', async () => {
    const env1 = createTestEnv(true);
    const env2 = createTestEnv(false);
    try {
      const exportRes = await env1.app.request('/api/backup/json');
      expect(exportRes.status).toBe(200);
      const backupJson = await exportRes.json();

      const importRes = await env2.app.request('/api/backup/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup: backupJson, mode: 'replace' })
      });
      expect(importRes.status).toBe(200);

      const boot1 = await (
        await env1.app.request('/api/bootstrap?date=2026-11-24')
      ).json();
      const boot2 = await (
        await env2.app.request('/api/bootstrap?date=2026-11-24')
      ).json();

      expect(boot2.circles.length).toBe(boot1.circles.length);
      expect(boot2.people.length).toBe(boot1.people.length);
      expect(boot2.recentInteractions.length).toBe(
        boot1.recentInteractions.length
      );
      expect(boot2.ritual.items.map((p: { id: string }) => p.id)).toEqual(
        boot1.ritual.items.map((p: { id: string }) => p.id)
      );
    } finally {
      env1.db.close();
      env2.db.close();
    }
  });

  it('roundtrips CSV backup with commas, quotes, and multiline notes losslessly', async () => {
    const env1 = createTestEnv(false);
    const env2 = createTestEnv(false);
    try {
      const personRes = await env1.app.request('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Elena "Leni" Cruz',
          circleId: 'circle-family',
          city: 'Chicago, IL',
          sharedInterests: ['gardening', 'baking'],
          pinnedContext: 'Loves spicy ramen,\nand rainy Sunday walks.'
        })
      });
      const { person } = (await personRes.json()) as {
        person: { id: string };
      };

      await env1.app.request('/api/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personId: person.id,
          occurredAt: '2026-11-10',
          kind: 'call',
          location: 'Phone',
          summary: 'Talked about "holiday" plans, travel, and family recipes',
          followUp: 'Send recipe card'
        })
      });

      const csvRes = await env1.app.request('/api/backup/csv');
      expect(csvRes.status).toBe(200);
      const csvText = await csvRes.text();
      expect(parseCsv(csvText).length).toBe(2);

      const importRes = await env2.app.request('/api/backup/csv', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
        body: csvText
      });
      expect(importRes.status).toBe(200);

      const detailRes = await env2.app.request(`/api/people/${person.id}`);
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as {
        person: { name: string; city: string; pinnedContext: string };
        interactions: Array<{ summary: string; followUp: string }>;
      };

      expect(detail.person.name).toBe('Elena "Leni" Cruz');
      expect(detail.person.city).toBe('Chicago, IL');
      expect(detail.person.pinnedContext).toBe(
        'Loves spicy ramen,\nand rainy Sunday walks.'
      );
      expect(detail.interactions[0].summary).toBe(
        'Talked about "holiday" plans, travel, and family recipes'
      );
      expect(detail.interactions[0].followUp).toBe('Send recipe card');
    } finally {
      env1.db.close();
      env2.db.close();
    }
  });

  it('exports a valid standalone SQLite database and restores it into a clean instance', async () => {
    const env1 = createTestEnv(true);
    const env2 = createTestEnv(false);
    try {
      const exportRes = await env1.app.request('/api/backup/sqlite');
      expect(exportRes.status).toBe(200);
      const bytes = new Uint8Array(await exportRes.arrayBuffer());

      expect(
        Buffer.from(bytes.subarray(0, 16)).toString('utf8')
      ).toBe('SQLite format 3\0');

      const inspectPath = path.join(env1.dir, 'exported-inspect.sqlite');
      fs.writeFileSync(inspectPath, bytes);
      const standalone = new Database(inspectPath, { readonly: true });
      const countRow = standalone
        .prepare('SELECT COUNT(*) AS count FROM people')
        .get() as { count: number };
      standalone.close();
      expect(countRow.count).toBe(9);

      const importRes = await env2.app.request('/api/backup/sqlite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes
      });
      expect(importRes.status).toBe(200);

      const boot2 = (await (
        await env2.app.request('/api/bootstrap?date=2026-11-24')
      ).json()) as { people: unknown[]; recentInteractions: unknown[] };
      expect(boot2.people.length).toBe(9);
      expect(boot2.recentInteractions.length).toBe(10);
    } finally {
      env1.db.close();
      env2.db.close();
    }
  });

  it('supports full circle CRUD with safe member reassignment and collision guards', async () => {
    const { db, app } = createTestEnv(false);
    try {
      const c1Res = await app.request('/api/circles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Neighbors',
          cadenceDays: 20,
          targetSize: 10,
          description: 'Folks on the block',
          colorToken: 'sage'
        })
      });
      expect(c1Res.status).toBe(201);
      const { circle: c1 } = (await c1Res.json()) as {
        circle: { id: string; name: string; slug: string; cadenceDays: number };
      };
      expect(c1.name).toBe('Neighbors');
      expect(c1.cadenceDays).toBe(20);

      // Duplicate name must generate unique id/slug cleanly
      const c2Res = await app.request('/api/circles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Neighbors',
          cadenceDays: 45,
          targetSize: 8,
          colorToken: 'plum'
        })
      });
      expect(c2Res.status).toBe(201);
      const { circle: c2 } = (await c2Res.json()) as {
        circle: { id: string; slug: string };
      };
      expect(c2.id).not.toBe(c1.id);
      expect(c2.slug).not.toBe(c1.slug);

      // Update circle fields
      const patchRes = await app.request(`/api/circles/${c1.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Block Crew',
          cadenceDays: 12,
          targetSize: 6,
          description: 'Updated block note',
          colorToken: 'terracotta'
        })
      });
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as {
        circle: { name: string; cadenceDays: number; targetSize: number; colorToken: string };
      };
      expect(patched.circle.name).toBe('Block Crew');
      expect(patched.circle.cadenceDays).toBe(12);
      expect(patched.circle.targetSize).toBe(6);
      expect(patched.circle.colorToken).toBe('terracotta');

      // Add an active person and an archived person to c1
      const activeP = await app.request('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Rina', circleId: c1.id })
      });
      expect(activeP.status).toBe(201);
      const archivedP = await app.request('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Budi', circleId: c1.id })
      });
      const archivedData = (await archivedP.json()) as {
        person: { id: string };
      };
      await app.request(`/api/people/${archivedData.person.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived: true })
      });

      // Deleting without reassignment fails with 400
      const failDel = await app.request(`/api/circles/${c1.id}`, {
        method: 'DELETE'
      });
      expect(failDel.status).toBe(400);

      // Deleting with reassignment moves both active and archived people
      const okDel = await app.request(
        `/api/circles/${c1.id}?reassignTo=circle-close-15`,
        { method: 'DELETE' }
      );
      expect(okDel.status).toBe(200);
      const okDelJson = (await okDel.json()) as {
        ok: boolean;
        movedPeopleCount: number;
      };
      expect(okDelJson.movedPeopleCount).toBe(2);

      const allPeopleRes = await app.request(
        '/api/people?includeArchived=true'
      );
      const allPeople = (await allPeopleRes.json()) as {
        people: Array<{ name: string; circleId: string }>;
      };
      expect(allPeople.people.every((p) => p.circleId === 'circle-close-15')).toBe(
        true
      );

      // Delete down to 1 circle and confirm last remaining circle cannot be deleted
      const listRes = await app.request('/api/circles');
      const { circles } = (await listRes.json()) as {
        circles: Array<{ id: string }>;
      };
      for (const c of circles.slice(1)) {
        const dRes = await app.request(
          `/api/circles/${c.id}?reassignTo=${circles[0].id}`,
          { method: 'DELETE' }
        );
        expect(dRes.status).toBe(200);
      }
      const lastDel = await app.request(`/api/circles/${circles[0].id}`, {
        method: 'DELETE'
      });
      expect(lastDel.status).toBe(400);
    } finally {
      db.close();
    }
  });

  it('edits interactions, manages follow-up completion, and updates life dates', async () => {
    const { db, app } = createTestEnv(true);
    try {
      const bootBefore = (await (
        await app.request('/api/bootstrap?date=2026-11-24')
      ).json()) as {
        openFollowUps: Array<{ interactionId: string; personId: string }>;
        stats: { openFollowUpCount: number };
      };
      expect(bootBefore.openFollowUps.length).toBeGreaterThan(0);
      expect(bootBefore.stats.openFollowUpCount).toBe(
        bootBefore.openFollowUps.length
      );

      const targetId = 'sample-int-maya-1';
      const patchDone = await app.request(`/api/interactions/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: 'Updated coffee chat about kiln glazing',
          location: 'Coava Coffee',
          occurredAt: '2026-11-01',
          kind: 'meetup',
          followUpDone: true,
          referenceDate: '2026-11-24'
        })
      });
      expect(patchDone.status).toBe(200);
      const patched = (await patchDone.json()) as {
        interaction: {
          summary: string;
          location: string;
          occurredAt: string;
          kind: string;
          followUpDone: boolean;
        };
      };
      expect(patched.interaction.summary).toBe(
        'Updated coffee chat about kiln glazing'
      );
      expect(patched.interaction.location).toBe('Coava Coffee');
      expect(patched.interaction.occurredAt).toBe('2026-11-01');
      expect(patched.interaction.kind).toBe('meetup');
      expect(patched.interaction.followUpDone).toBe(true);

      const openFuRes = await app.request('/api/follow-ups');
      const openFu = (await openFuRes.json()) as {
        followUps: Array<{ interactionId: string }>;
      };
      expect(openFu.followUps.map((f) => f.interactionId)).not.toContain(
        targetId
      );

      const allFuRes = await app.request('/api/follow-ups?includeDone=true');
      const allFu = (await allFuRes.json()) as {
        followUps: Array<{ interactionId: string; followUpDone: boolean }>;
      };
      const found = allFu.followUps.find((f) => f.interactionId === targetId);
      expect(found?.followUpDone).toBe(true);

      // Clearing followUp text must force followUpDone back to false
      const clearFu = await app.request(`/api/interactions/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUp: '' })
      });
      const cleared = (await clearFu.json()) as {
        interaction: { followUp: string; followUpDone: boolean };
      };
      expect(cleared.interaction.followUp).toBe('');
      expect(cleared.interaction.followUpDone).toBe(false);

      // Edit a life date, including Feb 29 annual birthday preservation
      const ldPatch = await app.request('/api/life-dates/sample-ld-maya-bday', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: 'Leap Birthday',
          dateMonth: 2,
          dateDay: 29,
          dateYear: null,
          recurringAnnual: true,
          note: 'Bring matcha cake',
          referenceDate: '2026-11-24'
        })
      });
      expect(ldPatch.status).toBe(200);
      const ldJson = (await ldPatch.json()) as {
        lifeDate: {
          label: string;
          dateMonth: number;
          dateDay: number;
          note: string;
        };
      };
      expect(ldJson.lifeDate.label).toBe('Leap Birthday');
      expect(ldJson.lifeDate.dateMonth).toBe(2);
      expect(ldJson.lifeDate.dateDay).toBe(29);
      expect(ldJson.lifeDate.note).toBe('Bring matcha cake');
    } finally {
      db.close();
    }
  });

  it('archives and restores contacts cleanly across ritual, follow-ups, and stats', async () => {
    const { db, app } = createTestEnv(true);
    try {
      const archiveRes = await app.request('/api/people/sample-maya-lin', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          archived: true,
          referenceDate: '2026-11-24'
        })
      });
      expect(archiveRes.status).toBe(200);

      const bootRes = await app.request('/api/bootstrap?date=2026-11-24');
      const boot = (await bootRes.json()) as {
        people: Array<{ id: string }>;
        ritual: { items: Array<{ id: string }> };
        openFollowUps: Array<{ personId: string }>;
        stats: { peopleCount: number; archivedPeopleCount: number };
      };
      expect(boot.people.map((p) => p.id)).not.toContain('sample-maya-lin');
      expect(boot.ritual.items.map((p) => p.id)).not.toContain(
        'sample-maya-lin'
      );
      expect(boot.openFollowUps.map((f) => f.personId)).not.toContain(
        'sample-maya-lin'
      );
      expect(boot.stats.peopleCount).toBe(8);
      expect(boot.stats.archivedPeopleCount).toBe(1);

      const incRes = await app.request(
        '/api/people?includeArchived=true&date=2026-11-24'
      );
      const inc = (await incRes.json()) as {
        people: Array<{ id: string; archived: boolean }>;
      };
      expect(
        inc.people.find((p) => p.id === 'sample-maya-lin')?.archived
      ).toBe(true);

      // Restore
      await app.request('/api/people/sample-maya-lin', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          archived: false,
          referenceDate: '2026-11-24'
        })
      });
      const bootAfter = (await (
        await app.request('/api/bootstrap?date=2026-11-24')
      ).json()) as {
        stats: { peopleCount: number; archivedPeopleCount: number };
      };
      expect(bootAfter.stats.peopleCount).toBe(9);
      expect(bootAfter.stats.archivedPeopleCount).toBe(0);
    } finally {
      db.close();
    }
  });

  it('supports moments search, multi-filter querying, and pagination', async () => {
    const { db, app } = createTestEnv(true);
    try {
      // Mark one follow-up done so we have both open & done states
      await app.request('/api/interactions/sample-int-maya-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUpDone: true })
      });

      // Page 1 & Page 2
      const p1 = (await (
        await app.request('/api/interactions?limit=4&offset=0')
      ).json()) as {
        interactions: Array<{ id: string }>;
        total: number;
        hasMore: boolean;
      };
      const p2 = (await (
        await app.request('/api/interactions?limit=4&offset=4')
      ).json()) as {
        interactions: Array<{ id: string }>;
        total: number;
        hasMore: boolean;
      };
      expect(p1.total).toBe(10);
      expect(p1.interactions).toHaveLength(4);
      expect(p1.hasMore).toBe(true);
      expect(p2.interactions).toHaveLength(4);
      expect(p2.hasMore).toBe(true);
      const ids1 = new Set(p1.interactions.map((i) => i.id));
      expect(p2.interactions.every((i) => !ids1.has(i.id))).toBe(true);

      // Search query q
      const qRes = (await (
        await app.request('/api/interactions?q=risograph')
      ).json()) as {
        interactions: Array<{ personId: string }>;
        total: number;
      };
      expect(qRes.total).toBe(1);
      expect(qRes.interactions[0].personId).toBe('sample-claire-moreau');

      // Filter by circleId + kind
      const ckRes = (await (
        await app.request(
          '/api/interactions?circleId=circle-inner-5&kind=walk'
        )
      ).json()) as {
        interactions: Array<{ id: string }>;
        total: number;
      };
      expect(ckRes.total).toBe(2);

      // Filter by followUp=done vs followUp=open
      const doneRes = (await (
        await app.request('/api/interactions?followUp=done')
      ).json()) as {
        interactions: Array<{ id: string; followUpDone: boolean }>;
      };
      expect(doneRes.interactions.map((i) => i.id)).toEqual([
        'sample-int-maya-1'
      ]);

      const openRes = (await (
        await app.request('/api/interactions?followUp=open')
      ).json()) as {
        interactions: Array<{ id: string; followUpDone: boolean }>;
      };
      expect(openRes.interactions.every((i) => !i.followUpDone)).toBe(true);
      expect(openRes.interactions.map((i) => i.id)).not.toContain(
        'sample-int-maya-1'
      );
    } finally {
      db.close();
    }
  });

  it('roundtrips followUpDone across JSON/CSV/SQLite and migrates v0.1 databases', async () => {
    const env1 = createTestEnv(true);
    const envJson = createTestEnv(false);
    const envCsv = createTestEnv(false);
    const envSql = createTestEnv(false);

    try {
      await env1.app.request('/api/interactions/sample-int-maya-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUpDone: true })
      });

      // JSON roundtrip
      const jsonBackup = await (
        await env1.app.request('/api/backup/json')
      ).json();
      await envJson.app.request('/api/backup/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup: jsonBackup, mode: 'replace' })
      });
      const jsonCheck = (await (
        await envJson.app.request('/api/interactions?followUp=done')
      ).json()) as { interactions: Array<{ id: string }> };
      expect(jsonCheck.interactions.map((i) => i.id)).toEqual([
        'sample-int-maya-1'
      ]);

      // CSV roundtrip
      const csvText = await (await env1.app.request('/api/backup/csv')).text();
      await envCsv.app.request('/api/backup/csv', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
        body: csvText
      });
      const csvCheck = (await (
        await envCsv.app.request('/api/interactions?followUp=done')
      ).json()) as { interactions: Array<{ id: string }> };
      expect(csvCheck.interactions.map((i) => i.id)).toEqual([
        'sample-int-maya-1'
      ]);

      // SQLite roundtrip
      const sqlBytes = new Uint8Array(
        await (await env1.app.request('/api/backup/sqlite')).arrayBuffer()
      );
      await envSql.app.request('/api/backup/sqlite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: sqlBytes
      });
      const sqlCheck = (await (
        await envSql.app.request('/api/interactions?followUp=done')
      ).json()) as { interactions: Array<{ id: string }> };
      expect(sqlCheck.interactions.map((i) => i.id)).toEqual([
        'sample-int-maya-1'
      ]);

      // v0.1 SQLite schema migration + legacy v0.1 SQLite backup import
      const legacyDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'warm-crm-v1-legacy-')
      );
      tempDirs.push(legacyDir);
      const legacyDbPath = path.join(legacyDir, 'v1.sqlite');
      const legacyRaw = new Database(legacyDbPath);
      legacyRaw.exec(`
        CREATE TABLE circles (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          cadence_days INTEGER NOT NULL,
          target_size INTEGER NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          color_token TEXT NOT NULL DEFAULT 'amber',
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE TABLE people (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          nickname TEXT NOT NULL DEFAULT '',
          circle_id TEXT NOT NULL,
          custom_cadence_days INTEGER,
          city TEXT NOT NULL DEFAULT '',
          neighborhood TEXT NOT NULL DEFAULT '',
          how_we_met TEXT NOT NULL DEFAULT '',
          shared_interests TEXT NOT NULL DEFAULT '[]',
          preferred_vibe TEXT NOT NULL DEFAULT '',
          pinned_context TEXT NOT NULL DEFAULT '',
          snoozed_until TEXT,
          archived INTEGER NOT NULL DEFAULT 0,
          is_sample INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE life_dates (
          id TEXT PRIMARY KEY,
          person_id TEXT NOT NULL,
          label TEXT NOT NULL,
          date_month INTEGER NOT NULL,
          date_day INTEGER NOT NULL,
          date_year INTEGER,
          recurring_annual INTEGER NOT NULL DEFAULT 1,
          note TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE interactions (
          id TEXT PRIMARY KEY,
          person_id TEXT NOT NULL,
          occurred_at TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'note',
          location TEXT NOT NULL DEFAULT '',
          summary TEXT NOT NULL,
          follow_up TEXT NOT NULL DEFAULT '',
          raw_input TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        INSERT INTO circles VALUES ('c1', 'Inner 5', 'inner-5', 14, 5, '', 'terracotta', 1, '2026-01-01');
        INSERT INTO people VALUES ('p1', 'Maya Lin', '', 'c1', NULL, 'Portland', '', '', '[]', '', '', NULL, 0, 0, '2026-01-01', '2026-01-01');
        INSERT INTO interactions VALUES ('i1', 'p1', '2026-11-01', 'coffee', 'Heart', 'Had oat cortado', 'Send ceramic mug link', '', '2026-11-01');
      `);
      legacyRaw.close();

      // Test importing v0.1 sqlite file into a v0.2 app
      const legacyBytes = fs.readFileSync(legacyDbPath);
      const envLegacyImport = createTestEnv(false);
      try {
        const impRes = await envLegacyImport.app.request('/api/backup/sqlite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: new Uint8Array(legacyBytes)
        });
        expect(impRes.status).toBe(200);
        const importedDetail = (await (
          await envLegacyImport.app.request('/api/people/p1')
        ).json()) as {
          interactions: Array<{ id: string; followUpDone: boolean }>;
        };
        expect(importedDetail.interactions[0].followUpDone).toBe(false);
      } finally {
        envLegacyImport.db.close();
      }

      // Test opening v0.1 DB file directly via openDatabase() triggers idempotent migration
      const migratedDb = openDatabase(legacyDbPath);
      try {
        const cols = migratedDb
          .prepare('PRAGMA table_info(interactions)')
          .all() as Array<{ name: string }>;
        expect(cols.some((c) => c.name === 'follow_up_done')).toBe(true);
        const migratedApp = createApp(migratedDb, { dbPath: legacyDbPath });
        const detail = (await (
          await migratedApp.request('/api/people/p1')
        ).json()) as {
          interactions: Array<{ id: string; followUpDone: boolean }>;
        };
        expect(detail.interactions[0].followUpDone).toBe(false);
      } finally {
        migratedDb.close();
      }
    } finally {
      env1.db.close();
      envJson.db.close();
      envCsv.db.close();
      envSql.db.close();
    }
  });
});
