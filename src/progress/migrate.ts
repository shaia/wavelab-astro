/**
 * Progress written before the HUJI 77305 restructure (schema version 1) names lessons,
 * questions, objectives, predictions and figure tasks by the old module numbers. Version 2
 * uses the new numbers; src/lib/renumber-v2.json holds the old -> new map.
 */

import renumber from '~/lib/renumber-v2.json';

const MAP = new Map<number, number>(Object.entries(renumber.map).map(([k, v]) => [Number(k), v]));
const to = (old: string) => String(MAP.get(Number(old)) ?? Number(old));

/**
 * One v1 id in its v2 numbering. The id shapes are exclusive, so at most one rule applies:
 * "9.1" (lesson), "OBJ-9.1-2", "Q-9.1-04", "W-9.1-03", "Q-9-bagrut-1", "pred-9-1",
 * "fig-9-1a" and figure task keys such as "fig-9-1a:sweep".
 */
export function renumberId(id: string): string {
  return id
    .replace(/^(\d{1,2})(?=\.\d)/, (_, n: string) => to(n))
    .replace(/^((?:OBJ|Q|W)-)(\d{1,2})(?=\.\d)/, (_, p: string, n: string) => p + to(n))
    .replace(/^(Q-)(\d{1,2})(?=-bagrut)/, (_, p: string, n: string) => p + to(n))
    .replace(/^((?:pred|fig|ex)-)(\d{1,2})(?=-\d)/, (_, p: string, n: string) => p + to(n));
}

const rekey = <T>(rec: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(rec).map(([k, v]) => [renumberId(k), v]));

interface V1Attempt {
  qid: string;
  lesson?: string | null;
  objectives: string[];
  [k: string]: unknown;
}

/** A structurally valid v1 state (see parseProgress) rewritten with v2 ids and version 2. */
export function migrateV1(o: Record<string, unknown>): Record<string, unknown> {
  const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  return {
    ...o,
    version: 2,
    predictions: isRecord(o.predictions) ? rekey(o.predictions) : o.predictions,
    lessons: isRecord(o.lessons) ? rekey(o.lessons) : o.lessons,
    tasks: isRecord(o.tasks) ? rekey(o.tasks) : o.tasks,
    attempts: Array.isArray(o.attempts)
      ? (o.attempts as unknown[]).map((a) => {
          if (!a || typeof a !== 'object') return a;
          const at = a as V1Attempt;
          return {
            ...at,
            qid: typeof at.qid === 'string' ? renumberId(at.qid) : at.qid,
            lesson: typeof at.lesson === 'string' ? renumberId(at.lesson) : at.lesson,
            objectives: Array.isArray(at.objectives) ? at.objectives.map((x) => (typeof x === 'string' ? renumberId(x) : x)) : at.objectives,
          };
        })
      : o.attempts,
  };
}
