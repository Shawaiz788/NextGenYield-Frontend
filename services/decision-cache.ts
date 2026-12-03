/**
 * frontend/services/decision-cache.ts
 * Persistent per-field offline cache for AgronomicDecisionDTO (Report UC-6 Alt-Flow 2-A & §4.4.2).
 * Uses AsyncStorage so full decision traces + 7-day windows persist without SecureStore's 2KB limit.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AgronomicDecisionDTO } from './api-client';
import { logger } from './logger';

const KEY_PREFIX = 'nextgenyield_decision_cache_v1_';

export interface CachedDecisionEntry {
  decision: AgronomicDecisionDTO;
  cachedAt: string;
}

export const decisionCache = {
  async save(fieldId: string, decision: AgronomicDecisionDTO): Promise<void> {
    if (!fieldId) return;
    try {
      const entry: CachedDecisionEntry = {
        decision,
        cachedAt: decision.computed_at || new Date().toISOString(),
      };
      await AsyncStorage.setItem(`${KEY_PREFIX}${fieldId}`, JSON.stringify(entry));
    } catch (err: any) {
      logger.warn('[NextGenYield:DecisionCache] Failed to persist cached decision:', err?.message || err);
    }
  },

  async load(fieldId: string): Promise<CachedDecisionEntry | null> {
    if (!fieldId) return null;
    try {
      const raw = await AsyncStorage.getItem(`${KEY_PREFIX}${fieldId}`);
      if (!raw) return null;
      return JSON.parse(raw) as CachedDecisionEntry;
    } catch (err: any) {
      logger.warn('[NextGenYield:DecisionCache] Failed to read cached decision:', err?.message || err);
      return null;
    }
  },
};

export function formatCachedStaleLabel(isoTimestamp: string, isUrdu: boolean): string {
  const ts = Date.parse(isoTimestamp);
  if (isNaN(ts)) {
    return isUrdu ? 'محفوظ شدہ آف لائن مشورہ' : 'Cached offline advice';
  }
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 2) {
    return isUrdu ? 'محفوظ شدہ · ابھی تازہ کیا گیا' : 'Cached · just now';
  }
  if (diffMin < 60) {
    return isUrdu ? `محفوظ شدہ · ${diffMin} منٹ قبل` : `Cached · ${diffMin}m ago`;
  }
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) {
    return isUrdu ? `محفوظ شدہ · ${diffHr} گھنٹے قبل` : `Cached · ${diffHr}h ago`;
  }
  const diffDays = Math.round(diffHr / 24);
  return isUrdu ? `محفوظ شدہ · ${diffDays} دن قبل` : `Cached · ${diffDays}d ago`;
}
