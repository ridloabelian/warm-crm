import fs from 'node:fs';
import type Database from 'better-sqlite3';
import {
  daysUntilLifeDate,
  formatShortMonthDay,
  todayLocalISO
} from '../../shared/dates.js';
import type {
  BootstrapResponse,
  Circle,
  CircleColorToken,
  FollowUpThreadItem,
  Interaction,
  InteractionKind,
  InteractionsPageResponse,
  LifeDate,
  PersonEnriched,
  PersonRecord,
  RecentInteractionItem,
  UpcomingLifeDateItem,
  WeeklyRitualResponse,
  WorkspaceStats
} from '../../shared/types.js';
import {
  type CircleRow,
  type InteractionRow,
  type LifeDateRow,
  type PersonRow,
  getMeta,
  mapCircleRow,
  mapInteractionRow,
  mapLifeDateRow,
  mapPersonRow
} from '../db/schema.js';
import { computeCadenceMetrics, formatLastInteractionLine } from './cadence.js';
import { generateMeetupPrompt } from './prompts.js';
import { selectWeeklyRitual } from './ritual.js';

export function listCircles(db: Database.Database): Circle[] {
  const rows = db
    .prepare('SELECT * FROM circles ORDER BY sort_order ASC, name ASC')
    .all() as CircleRow[];
  return rows.map(mapCircleRow);
}

export function listPeopleRecords(
  db: Database.Database,
  includeArchived = false
): PersonRecord[] {
  const rows = (
    includeArchived
      ? db.prepare('SELECT * FROM people ORDER BY name ASC').all()
      : db
          .prepare('SELECT * FROM people WHERE archived = 0 ORDER BY name ASC')
          .all()
  ) as PersonRow[];
  return rows.map(mapPersonRow);
}

export function listAllLifeDates(db: Database.Database): LifeDate[] {
  const rows = db
    .prepare('SELECT * FROM life_dates ORDER BY date_month ASC, date_day ASC')
    .all() as LifeDateRow[];
  return rows.map(mapLifeDateRow);
}

export function listAllInteractions(db: Database.Database): Interaction[] {
  const rows = db
    .prepare(
      'SELECT * FROM interactions ORDER BY occurred_at DESC, created_at DESC'
    )
    .all() as InteractionRow[];
  return rows.map(mapInteractionRow);
}

export function buildEnrichedPeople(
  db: Database.Database,
  referenceDateStr: string = todayLocalISO(),
  includeArchived = false
): PersonEnriched[] {
  const circles = listCircles(db);
  const circleMap = new Map(circles.map((c) => [c.id, c]));
  const fallbackCircle = circles[0];

  const people = listPeopleRecords(db, includeArchived);
  const lifeDates = listAllLifeDates(db);
  const interactions = listAllInteractions(db);

  const lifeDatesByPerson = new Map<string, LifeDate[]>();
  for (const ld of lifeDates) {
    const daysUntil = daysUntilLifeDate(ld, referenceDateStr);
    const enrichedLd: LifeDate = {
      ...ld,
      daysUntil,
      formattedDate: formatShortMonthDay(
        ld.dateMonth,
        ld.dateDay,
        ld.recurringAnnual ? null : ld.dateYear
      )
    };
    const arr = lifeDatesByPerson.get(ld.personId);
    if (arr) {
      arr.push(enrichedLd);
    } else {
      lifeDatesByPerson.set(ld.personId, [enrichedLd]);
    }
  }

  const interactionsByPerson = new Map<string, Interaction[]>();
  for (const inter of interactions) {
    const arr = interactionsByPerson.get(inter.personId);
    if (arr) {
      arr.push(inter);
    } else {
      interactionsByPerson.set(inter.personId, [inter]);
    }
  }

  return people.map((person) => {
    const circle = circleMap.get(person.circleId) ?? fallbackCircle;
    const personInteractions = interactionsByPerson.get(person.id) ?? [];
    const lastInteraction = personInteractions[0] ?? null;
    const personLifeDates = [...(lifeDatesByPerson.get(person.id) ?? [])].sort(
      (a, b) => {
        const aDays = a.daysUntil ?? 9999;
        const bDays = b.daysUntil ?? 9999;
        return aDays - bDays;
      }
    );

    const upcomingLifeDate =
      personLifeDates.find(
        (ld) => ld.daysUntil != null && ld.daysUntil >= 0 && ld.daysUntil <= 45
      ) ?? null;

    const cadence = computeCadenceMetrics(
      person,
      circle,
      lastInteraction,
      referenceDateStr
    );

    const openFollowUpCount = personInteractions.filter(
      (inter) => inter.followUp.trim() !== '' && !inter.followUpDone
    ).length;

    return {
      ...person,
      circleName: circle.name,
      circleSlug: circle.slug,
      circleColor: circle.colorToken,
      cadence,
      lastInteraction,
      lastInteractionLine: formatLastInteractionLine(lastInteraction),
      lifeDates: personLifeDates,
      upcomingLifeDate,
      meetupPrompt: generateMeetupPrompt(
        person,
        circle,
        lastInteraction,
        upcomingLifeDate
      ),
      interactionCount: personInteractions.length,
      openFollowUpCount
    };
  });
}

export function buildWeeklyRitual(
  enrichedPeople: PersonEnriched[],
  referenceDateStr: string,
  limit = 3
): WeeklyRitualResponse {
  const { items, totalOverdueCount, snoozedCount } = selectWeeklyRitual(
    enrichedPeople,
    limit
  );

  const upcomingLifeDates: UpcomingLifeDateItem[] = [];
  for (const p of enrichedPeople) {
    if (p.archived) continue;
    for (const ld of p.lifeDates) {
      if (ld.daysUntil != null && ld.daysUntil >= 0 && ld.daysUntil <= 30) {
        upcomingLifeDates.push({
          ...ld,
          personName: p.name,
          circleName: p.circleName,
          circleColor: p.circleColor
        });
      }
    }
  }

  upcomingLifeDates.sort((a, b) => (a.daysUntil ?? 999) - (b.daysUntil ?? 999));

  return {
    referenceDate: referenceDateStr,
    items,
    totalOverdueCount,
    snoozedCount,
    upcomingLifeDates
  };
}

const VALID_COLORS = new Set<CircleColorToken>([
  'terracotta',
  'amber',
  'sage',
  'plum'
]);

function normalizeCircleColor(raw: string | null | undefined): CircleColorToken {
  return VALID_COLORS.has(raw as CircleColorToken)
    ? (raw as CircleColorToken)
    : 'amber';
}

export interface InteractionQueryOptions {
  q?: string;
  personId?: string;
  circleId?: string;
  kind?: InteractionKind;
  followUpStatus?: 'all' | 'open' | 'done';
  limit?: number;
  offset?: number;
}

interface JoinedInteractionRow extends InteractionRow {
  person_name: string | null;
  circle_name: string | null;
  circle_color: string | null;
}

export function buildFollowUpThreads(
  db: Database.Database,
  includeDone = false
): FollowUpThreadItem[] {
  const whereClauses = ["p.archived = 0", "TRIM(i.follow_up) <> ''"];
  if (!includeDone) {
    whereClauses.push('i.follow_up_done = 0');
  }

  const rows = db
    .prepare(
      `
      SELECT
        i.*,
        p.name AS person_name,
        c.name AS circle_name,
        c.color_token AS circle_color
      FROM interactions i
      INNER JOIN people p ON p.id = i.person_id
      LEFT JOIN circles c ON c.id = p.circle_id
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY i.occurred_at DESC, i.created_at DESC
    `
    )
    .all() as JoinedInteractionRow[];

  return rows.map((row) => {
    const inter = mapInteractionRow(row);
    return {
      interactionId: inter.id,
      personId: inter.personId,
      personName: row.person_name ?? 'Unknown',
      circleName: row.circle_name ?? 'Circle',
      circleColor: normalizeCircleColor(row.circle_color),
      occurredAt: inter.occurredAt,
      kind: inter.kind,
      location: inter.location,
      summary: inter.summary,
      followUp: inter.followUp,
      followUpDone: inter.followUpDone
    };
  });
}

export function queryInteractions(
  db: Database.Database,
  options: InteractionQueryOptions = {}
): InteractionsPageResponse {
  const limitRaw = options.limit ?? 25;
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, Math.round(limitRaw)))
    : 25;
  const offsetRaw = options.offset ?? 0;
  const offset = Number.isFinite(offsetRaw)
    ? Math.max(0, Math.round(offsetRaw))
    : 0;

  const whereClauses: string[] = [];
  const params: Array<string | number> = [];

  const q = options.q?.trim();
  if (q) {
    const escaped = q.toLowerCase().replace(/[\\%_]/g, '\\$&');
    const likePattern = `%${escaped}%`;
    whereClauses.push(
      `(LOWER(i.summary) LIKE ? ESCAPE '\\' OR LOWER(i.location) LIKE ? ESCAPE '\\' OR LOWER(i.follow_up) LIKE ? ESCAPE '\\' OR LOWER(p.name) LIKE ? ESCAPE '\\' OR LOWER(p.nickname) LIKE ? ESCAPE '\\')`
    );
    params.push(likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  if (options.personId?.trim()) {
    whereClauses.push('i.person_id = ?');
    params.push(options.personId.trim());
  }

  if (options.circleId?.trim()) {
    whereClauses.push('p.circle_id = ?');
    params.push(options.circleId.trim());
  }

  if (options.kind) {
    whereClauses.push('i.kind = ?');
    params.push(options.kind);
  }

  if (options.followUpStatus === 'open') {
    whereClauses.push("TRIM(i.follow_up) <> '' AND i.follow_up_done = 0");
  } else if (options.followUpStatus === 'done') {
    whereClauses.push("TRIM(i.follow_up) <> '' AND i.follow_up_done = 1");
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const fromSql = `
    FROM interactions i
    INNER JOIN people p ON p.id = i.person_id
    LEFT JOIN circles c ON c.id = p.circle_id
    ${whereSql}
  `;

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count ${fromSql}`)
    .get(...params) as { count: number };
  const total = totalRow.count;

  const rows = db
    .prepare(
      `
      SELECT
        i.*,
        p.name AS person_name,
        c.name AS circle_name,
        c.color_token AS circle_color
      ${fromSql}
      ORDER BY i.occurred_at DESC, i.created_at DESC
      LIMIT ? OFFSET ?
    `
    )
    .all(...params, limit, offset) as JoinedInteractionRow[];

  const interactions: RecentInteractionItem[] = rows.map((row) => ({
    ...mapInteractionRow(row),
    personName: row.person_name ?? 'Unknown',
    circleName: row.circle_name ?? 'Circle',
    circleColor: normalizeCircleColor(row.circle_color)
  }));

  return {
    interactions,
    total,
    limit,
    offset,
    hasMore: offset + interactions.length < total
  };
}

export function buildRecentInteractions(
  db: Database.Database,
  limit = 40
): RecentInteractionItem[] {
  return queryInteractions(db, { limit, offset: 0 }).interactions;
}

export function buildWorkspaceStats(
  db: Database.Database,
  dbPath: string
): WorkspaceStats {
  const circleCount = (
    db.prepare('SELECT COUNT(*) AS count FROM circles').get() as { count: number }
  ).count;
  const peopleCount = (
    db.prepare('SELECT COUNT(*) AS count FROM people WHERE archived = 0').get() as {
      count: number;
    }
  ).count;
  const archivedPeopleCount = (
    db.prepare('SELECT COUNT(*) AS count FROM people WHERE archived = 1').get() as {
      count: number;
    }
  ).count;
  const interactionCount = (
    db.prepare('SELECT COUNT(*) AS count FROM interactions').get() as {
      count: number;
    }
  ).count;
  const lifeDateCount = (
    db.prepare('SELECT COUNT(*) AS count FROM life_dates').get() as {
      count: number;
    }
  ).count;
  const openFollowUpCount = (
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM interactions i INNER JOIN people p ON p.id = i.person_id WHERE p.archived = 0 AND TRIM(i.follow_up) <> '' AND i.follow_up_done = 0"
      )
      .get() as { count: number }
  ).count;

  let dbSizeBytes = 0;
  if (dbPath !== ':memory:') {
    try {
      dbSizeBytes = fs.statSync(dbPath).size;
    } catch {
      dbSizeBytes = 0;
    }
  }

  const sampleMeta = getMeta(db, 'sample_data_enabled');
  const sampleCount = (
    db.prepare('SELECT COUNT(*) AS count FROM people WHERE is_sample = 1').get() as {
      count: number;
    }
  ).count;

  return {
    dbPath,
    dbSizeBytes,
    circleCount,
    peopleCount,
    archivedPeopleCount,
    interactionCount,
    lifeDateCount,
    openFollowUpCount,
    sampleDataEnabled: sampleMeta === 'true' || sampleCount > 0
  };
}

export function buildBootstrapResponse(
  db: Database.Database,
  dbPath: string,
  referenceDateStr: string = todayLocalISO()
): BootstrapResponse {
  const circles = listCircles(db);
  const people = buildEnrichedPeople(db, referenceDateStr, false);
  const ritual = buildWeeklyRitual(people, referenceDateStr, 3);
  const recentInteractions = buildRecentInteractions(db, 40);
  const openFollowUps = buildFollowUpThreads(db, false);
  const stats = buildWorkspaceStats(db, dbPath);

  return {
    referenceDate: referenceDateStr,
    circles,
    people,
    ritual,
    recentInteractions,
    openFollowUps,
    stats
  };
}
