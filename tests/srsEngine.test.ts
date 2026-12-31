import { describe, expect, it } from 'vitest';
import {
  applyPauseShift,
  evaluateQuality,
  getFastThresholdMs,
  getHeatmapClass,
  updateHifzProgress,
} from '../src/services/srsEngine';
import type { HifzProgress } from '../src/types/srs';

describe('srsEngine - evaluateQuality & SM-2', () => {
  it('memetakan kualitas q = 0, 1, 3, 4, 5 dengan ambang waktu dinamis', () => {
    expect(getFastThresholdMs(5)).toBe(9000);
    expect(evaluateQuality(false, false, 2000, 5, true)).toBe(0);
    expect(evaluateQuality(false, false, 2000, 5)).toBe(1);
    expect(evaluateQuality(true, true, 2000, 5)).toBe(3);
    expect(evaluateQuality(true, false, 9500, 5)).toBe(4);
    expect(evaluateQuality(true, false, 9000, 5)).toBe(5);
  });

  it('menghitung interval SM-2 (1 -> 3 -> 7 -> round(interval*EF)) dan status review', () => {
    const r1 = updateHifzProgress(undefined, '78:1', 5, '2026-12-01');
    expect(r1.isDueReview).toBe(true);
    expect(r1.progress.interval_days).toBe(1);
    expect(r1.progress.next_review_date).toBe('2026-12-02');
    expect(r1.progress.status).toBe('learning');

    const r2 = updateHifzProgress(r1.progress, '78:1', 5, '2026-12-02');
    expect(r2.progress.interval_days).toBe(3);
    expect(r2.progress.next_review_date).toBe('2026-12-05');

    const r3 = updateHifzProgress(r2.progress, '78:1', 5, '2026-12-05');
    expect(r3.progress.interval_days).toBe(7);

    const r4 = updateHifzProgress(r3.progress, '78:1', 5, '2026-12-12');
    expect(r4.progress.interval_days).toBeGreaterThanOrEqual(14);
    expect(r4.progress.status).toBe('review');
  });

  it('mencegah inflasi interval saat latihan di luar jatuh tempo', () => {
    const existing: HifzProgress = {
      verse_key: '78:2',
      status: 'learning',
      ease_factor: 2.5,
      interval_days: 3,
      repetitions: 2,
      lapse_count: 0,
      introduced_date: '2026-12-01',
      last_reviewed_date: '2026-12-02',
      next_review_date: '2026-12-05',
      last_applied_pause_id: null,
      updated_at: '2026-12-02T00:00:00.000Z',
    };

    const early = updateHifzProgress(existing, '78:2', 5, '2026-12-03');
    expect(early.isDueReview).toBe(false);
    expect(early.progress.interval_days).toBe(3);
    expect(early.progress.next_review_date).toBe('2026-12-05');
    expect(early.progress.last_reviewed_date).toBe('2026-12-03');
  });

  it('mempertahankan status weak bila lapse_count >= 2 dan interval_days <= 3', () => {
    const weakItem: HifzProgress = {
      verse_key: '78:3',
      status: 'weak',
      ease_factor: 2.1,
      interval_days: 1,
      repetitions: 0,
      lapse_count: 2,
      introduced_date: '2026-12-01',
      last_reviewed_date: '2026-12-02',
      next_review_date: '2026-12-03',
      last_applied_pause_id: null,
      updated_at: '2026-12-02T00:00:00.000Z',
    };

    const res = updateHifzProgress(weakItem, '78:3', 4, '2026-12-03');
    expect(res.progress.interval_days).toBe(1);
    expect(res.progress.status).toBe('weak');
    expect(getHeatmapClass(res.progress)).toContain('bg-red-50');
  });
});

describe('srsEngine - applyPauseShift anti-double shift', () => {
  it('menggeser next_review_date sekali saja dan melewati ayat yang diulang saat jeda', () => {
    const items: HifzProgress[] = [
      {
        verse_key: '78:1',
        status: 'learning',
        ease_factor: 2.5,
        interval_days: 3,
        repetitions: 2,
        lapse_count: 0,
        introduced_date: '2026-12-01',
        last_reviewed_date: '2026-12-05',
        next_review_date: '2026-12-08',
        last_applied_pause_id: null,
        updated_at: '2026-12-05T00:00:00.000Z',
      },
      {
        verse_key: '78:2',
        status: 'learning',
        ease_factor: 2.5,
        interval_days: 3,
        repetitions: 2,
        lapse_count: 0,
        introduced_date: '2026-12-01',
        last_reviewed_date: '2026-12-11',
        next_review_date: '2026-12-14',
        last_applied_pause_id: null,
        updated_at: '2026-12-11T00:00:00.000Z',
      },
    ];

    const once = applyPauseShift(items, 'pause-1', '2026-12-10', '2026-12-15');
    expect(once[0].next_review_date).toBe('2026-12-13');
    expect(once[0].last_applied_pause_id).toBe('pause-1');
    expect(once[1].next_review_date).toBe('2026-12-14'); // diulang saat jeda -> tidak digeser

    const twice = applyPauseShift(once, 'pause-1', '2026-12-10', '2026-12-15');
    expect(twice[0].next_review_date).toBe('2026-12-13'); // tidak double shift
  });
});
