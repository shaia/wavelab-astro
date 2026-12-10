import { describe, expect, it } from 'vitest';
import { migrateV1, renumberId } from '~/progress/migrate';
import { parseProgress } from '~/progress/store';

describe('renumberId (v1 -> v2 module numbers)', () => {
  it.each([
    ['11.1', '9.1'], // standing waves
    ['9.1', '10.1'], // wave energy
    ['10.1', '11.1'], // impedance
    ['14.1', '31.1'], // Maxwell
    ['OBJ-11.1-5', 'OBJ-9.1-5'],
    ['Q-13.1-07', 'Q-14.1-07'],
    ['W-19.1-02', 'W-35.1-02'],
    ['Q-18-bagrut-3', 'Q-34-bagrut-3'],
    ['pred-16-1', 'pred-33-1'],
    ['fig-12-1b', 'fig-13-1b'],
    ['fig-9-1a:sweep', 'fig-10-1a:sweep'],
  ])('%s -> %s', (from, to) => expect(renumberId(from)).toBe(to));

  it('leaves unchanged modules and foreign ids alone', () => {
    for (const id of ['0.1', '8.1', 'OBJ-4.1-2', 'Q-17.1-01', 'MC-pluck-single-frequency', 'settings']) {
      expect(renumberId(id)).toBe(id);
    }
  });

  it('is a permutation on the built lessons (no two old lessons collide)', () => {
    const old = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((n) => `${n}.1`);
    expect(new Set(old.map(renumberId)).size).toBe(old.length);
  });
});

describe('progress v1 -> v2', () => {
  const v1 = {
    version: 1,
    createdAt: 5,
    predictions: { 'pred-11-1': { choice: 'b', at: 1 } },
    attempts: [{ qid: 'Q-11.1-02', lesson: '11.1', objectives: ['OBJ-11.1-3'], correct: true, at: 2 }],
    lessons: { '11.1': { visited: 1 }, '9.1': { completed: 3 } },
    tasks: { 'fig-11-1b:pluck': 4 },
  };

  it('migrates every id-bearing field', () => {
    const m = migrateV1(v1);
    expect(m.version).toBe(2);
    expect(Object.keys(m.predictions as object)).toEqual(['pred-9-1']);
    expect(m.lessons).toEqual({ '9.1': { visited: 1 }, '10.1': { completed: 3 } });
    expect(m.tasks).toEqual({ 'fig-9-1b:pluck': 4 });
    expect(m.attempts).toEqual([{ qid: 'Q-9.1-02', lesson: '9.1', objectives: ['OBJ-9.1-3'], correct: true, at: 2 }]);
  });

  it('parseProgress accepts a v1 file (e.g. an old export) and returns v2', () => {
    const p = parseProgress(v1)!;
    expect(p.version).toBe(2);
    expect(p.lessons['9.1']).toEqual({ visited: 1 });
    expect(p.attempts[0].qid).toBe('Q-9.1-02');
  });

  it('does not migrate v2 data twice', () => {
    const p = parseProgress({ ...v1, version: 2 })!;
    expect(p.lessons['11.1']).toEqual({ visited: 1 });
  });
});
