import { describe, expect, it } from 'vitest';
import { migrateBackup, type BackupPayload } from '../src/services/backup';

describe('backup - migrasi schema_version v2 -> v3', () => {
  it('memigrasikan cadangan v2 ke v3 dan memastikan ai_api_key bernilai null', () => {
    const legacyV2: BackupPayload = {
      schema_version: 2,
      exported_at: '2026-12-20T00:00:00.000Z',
      preferences: {
        calc_method: 'KEMENAG_RI',
        timezone: 'Asia/Jakarta',
        hifz_scope_juz: [30, 29],
        ai_api_key: 'should-be-cleared',
      },
      hifz_progress: [
        {
          verse_key: '78:1',
          status: 'learning',
          ease_factor: 2.5,
          interval_days: 3,
          repetitions: 2,
          lapse_count: 0,
          updated_at: '2026-12-20T00:00:00.000Z',
        },
      ],
      quiz_logs: [],
      bookmarks: [],
      highlights: [],
    };

    const migrated = migrateBackup(legacyV2);
    expect(migrated.schema_version).toBe(3);
    expect(migrated.preferences.ai_api_key).toBeNull();
    expect(migrated.preferences.hifz_scope).toEqual({ type: 'juz', ids: [30, 29] });
    expect(migrated.hifz_progress[0].last_applied_pause_id).toBeNull();
  });
});
