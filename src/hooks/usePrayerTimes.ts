import { useEffect, useState, useCallback } from 'react';
import { db } from '../db';
import type { PrayerTimesCache, UserPreferences } from '../types/preferences';
import { syncPrayerTimesCache } from '../services/prayerCalc';
import { scheduleWeeklyAlarms } from '../services/alarm';
import { getLocalDateString } from '../utils/date';

export function usePrayerTimes(prefs: UserPreferences) {
  const [todayTimes, setTodayTimes] = useState<PrayerTimesCache | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(
    async (forceRebuild = false) => {
      setLoading(true);
      const list = await syncPrayerTimesCache(prefs, forceRebuild);
      const todayKey = getLocalDateString(new Date(), prefs.timezone);
      const found = list.find((item) => item.date_local === todayKey) ?? list[0] ?? null;
      setTodayTimes(found);
      await scheduleWeeklyAlarms(list, prefs);
      setLoading(false);
    },
    [prefs]
  );

  useEffect(() => {
    void refresh(false);
  }, [refresh]);

  useEffect(() => {
    const checkExisting = async () => {
      const todayKey = getLocalDateString(new Date(), prefs.timezone);
      const cached = await db.prayer_times_cache.get(todayKey);
      if (cached) setTodayTimes(cached);
    };
    void checkExisting();
  }, [prefs.timezone]);

  return { todayTimes, loading, refresh };
}
