import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db';
import type { PrayerTimesCache, UserPreferences } from '../types/srs';
import { syncPrayerTimesCache } from '../services/prayerCalc';
import { scheduleWeeklyAlarms, type ScheduleAlarmsResult } from '../services/alarm';
import { getLocalDateString } from '../utils/date';

/**
 * Kunci perubahan parameter hisab:
 * Perubahan pada nilai ini wajib menghapus & menghitung ulang cache 30 hari penuh.
 */
function buildPrayerCalcKey(prefs: UserPreferences): string {
  const adj = prefs.prayer_adjustments;
  return [
    prefs.calc_method,
    prefs.timezone,
    prefs.city_id,
    prefs.lat,
    prefs.lng,
    adj.fajr,
    adj.sunrise,
    adj.dhuhr,
    adj.asr,
    adj.maghrib,
    adj.isha,
  ].join('|');
}

/**
 * Kunci perubahan pengaturan alarm & kuis mikro:
 * Perubahan pada nilai ini hanya menjadwalkan ulang notifikasi tanpa menghitung ulang cache 30 hari.
 */
function buildAlarmConfigKey(prefs: UserPreferences): string {
  return [
    prefs.city_name,
    [...prefs.adhan_enabled_prayers].sort().join(','),
    prefs.adhan_sound,
    prefs.micro_quiz_enabled ? '1' : '0',
    [...prefs.micro_quiz_prayers].sort().join(','),
    Math.max(10, prefs.micro_quiz_offset_minutes),
    prefs.is_pause_mode ? '1' : '0',
  ].join('|');
}

export function usePrayerTimes(prefs: UserPreferences) {
  const [todayTimes, setTodayTimes] = useState<PrayerTimesCache | null>(null);
  const [loading, setLoading] = useState(true);
  const [alarmStatus, setAlarmStatus] = useState<ScheduleAlarmsResult | null>(null);

  const prefsRef = useRef<UserPreferences>(prefs);
  prefsRef.current = prefs;

  const prevCalcKeyRef = useRef<string | null>(null);
  const prevAlarmKeyRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);

  const prayerCalcKey = useMemo(() => buildPrayerCalcKey(prefs), [prefs]);
  const alarmConfigKey = useMemo(() => buildAlarmConfigKey(prefs), [prefs]);

  const executeSync = useCallback(
    async (forceRebuild: boolean, overridePrefs?: UserPreferences) => {
      const requestId = ++requestIdRef.current;
      const targetPrefs = overridePrefs ?? prefsRef.current;
      const nextCalcKey = buildPrayerCalcKey(targetPrefs);
      const nextAlarmKey = buildAlarmConfigKey(targetPrefs);

      prevCalcKeyRef.current = nextCalcKey;
      prevAlarmKeyRef.current = nextAlarmKey;
      setLoading(true);

      try {
        const todayKey = getLocalDateString(new Date(), targetPrefs.timezone);

        if (!forceRebuild) {
          const cached = await db.prayer_times_cache.get(todayKey);
          if (cached && requestId === requestIdRef.current) {
            setTodayTimes(cached);
          }
        }

        const list = await syncPrayerTimesCache(targetPrefs, forceRebuild);
        if (requestId !== requestIdRef.current) return;

        const found = list.find((item) => item.date_local === todayKey) ?? list[0] ?? null;
        setTodayTimes(found);

        const result = await scheduleWeeklyAlarms(list, targetPrefs);
        if (requestId === requestIdRef.current) {
          setAlarmStatus(result);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const isInitial = prevCalcKeyRef.current === null;
    const calcChanged = !isInitial && prevCalcKeyRef.current !== prayerCalcKey;
    const alarmChanged = !isInitial && prevAlarmKeyRef.current !== alarmConfigKey;

    if (!isInitial && !calcChanged && !alarmChanged) return;

    void executeSync(calcChanged, prefsRef.current);
  }, [prayerCalcKey, alarmConfigKey, executeSync]);

  const refresh = useCallback(
    async (forceRebuild = false, overridePrefs?: UserPreferences) => {
      await executeSync(forceRebuild, overridePrefs);
    },
    [executeSync]
  );

  return { todayTimes, loading, alarmStatus, refresh };
}