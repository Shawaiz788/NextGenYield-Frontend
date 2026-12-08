/**
 * frontend/services/pending-scan-queue.ts
 * Persistent local queue for wheat canopy scans captured while offline or when
 * the AI inference server is unavailable. Stored in AsyncStorage so queued
 * images and completed results survive app restarts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { GrowthStagePrediction } from '@/services/growth-stage-api';
import { LaplacianBlurResult } from '@/components/laplacian-blur-checker';
import { logger } from '@/services/logger';

const STORAGE_KEY = 'nextgenyield_pending_scans_v1';
const MAX_QUEUE_ITEMS = 20;
const MAX_WEB_DATA_URI_CHARS = 1_500_000;

export type PendingScanStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type CaptureSource = 'camera' | 'gallery';

export interface PendingScanItem {
  id: string;
  imageUri: string;
  fieldId: string;
  fieldName: string;
  fieldCode: string;
  cropType: string;
  capturedAt: string;
  capturedAngle: number;
  isAngleGood: boolean;
  captureSource: CaptureSource;
  blurResult: LaplacianBlurResult | null;
  status: PendingScanStatus;
  prediction?: GrowthStagePrediction;
  errorMessage?: string;
  processedAt?: string;
}

export interface EnqueuePendingScanInput {
  imageUri: string;
  base64?: string | null;
  fieldId: string;
  fieldName: string;
  fieldCode: string;
  cropType?: string;
  capturedAngle: number;
  isAngleGood: boolean;
  captureSource: CaptureSource;
  blurResult: LaplacianBlurResult | null;
  errorMessage?: string;
}

function resolvePersistableImageUri(imageUri: string, base64?: string | null): string {
  // On web, blob: URLs are invalidated across page reloads. Prefer a data URI when available and bounded.
  if (Platform.OS === 'web' && imageUri.startsWith('blob:') && base64 && base64.length > 0) {
    const dataUri = base64.startsWith('data:') ? base64 : `data:image/jpeg;base64,${base64}`;
    if (dataUri.length <= MAX_WEB_DATA_URI_CHARS) {
      return dataUri;
    }
  }
  return imageUri;
}

async function readAll(): Promise<PendingScanItem[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as PendingScanItem[];
  } catch (err: any) {
    logger.warn('[NextGenYield:PendingScans] Failed to read queue:', err?.message || err);
    return [];
  }
}

async function writeAll(items: PendingScanItem[]): Promise<void> {
  try {
    const trimmed = items.slice(0, MAX_QUEUE_ITEMS);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch (err: any) {
    logger.warn('[NextGenYield:PendingScans] Failed to persist queue:', err?.message || err);
  }
}

export const pendingScanQueue = {
  async list(): Promise<PendingScanItem[]> {
    const items = await readAll();
    // Reset any items left in transient "processing" state from an interrupted session
    let changed = false;
    const normalized = items.map((item) => {
      if (item.status === 'processing') {
        changed = true;
        return { ...item, status: 'pending' as PendingScanStatus };
      }
      return item;
    });
    if (changed) {
      await writeAll(normalized);
    }
    return normalized;
  },

  async enqueue(input: EnqueuePendingScanInput): Promise<PendingScanItem> {
    const existing = await readAll();
    const item: PendingScanItem = {
      id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      imageUri: resolvePersistableImageUri(input.imageUri, input.base64),
      fieldId: input.fieldId,
      fieldName: input.fieldName,
      fieldCode: input.fieldCode,
      cropType: input.cropType || 'wheat',
      capturedAt: new Date().toISOString(),
      capturedAngle: input.capturedAngle,
      isAngleGood: input.isAngleGood,
      captureSource: input.captureSource,
      blurResult: input.blurResult,
      status: 'pending',
      errorMessage: input.errorMessage,
    };

    const next = [item, ...existing].slice(0, MAX_QUEUE_ITEMS);
    await writeAll(next);
    logger.info('[NextGenYield:PendingScans] Enqueued offline scan:', {
      id: item.id,
      fieldId: item.fieldId,
      angle: item.capturedAngle,
      isBlurry: item.blurResult?.isBlurry ?? null,
    });
    return item;
  },

  async update(id: string, patch: Partial<PendingScanItem>): Promise<PendingScanItem | null> {
    const existing = await readAll();
    let updated: PendingScanItem | null = null;
    const next = existing.map((item) => {
      if (item.id === id) {
        updated = { ...item, ...patch };
        return updated;
      }
      return item;
    });
    if (updated) {
      await writeAll(next);
    }
    return updated;
  },

  async remove(id: string): Promise<void> {
    const existing = await readAll();
    const next = existing.filter((item) => item.id !== id);
    await writeAll(next);
    logger.info('[NextGenYield:PendingScans] Removed queued scan:', id);
  },

  async clearCompleted(): Promise<void> {
    const existing = await readAll();
    const next = existing.filter((item) => item.status !== 'completed');
    await writeAll(next);
  },
};

/**
 * Determines whether an inference failure is due to connectivity or server
 * unavailability (and therefore should be auto-saved locally for later retry).
 */
export function isConnectivityOrServerUnavailableError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '').toLowerCase();
  if (!msg) return true;

  // Explicit HTTP 4xx validation errors (except 408 Request Timeout / 429 Too Many Requests)
  const httpMatch = msg.match(/\[(\d{3})\]/);
  if (httpMatch) {
    const status = Number(httpMatch[1]);
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      return false;
    }
    return true;
  }

  return (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('abort') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('offline') ||
    msg.includes('unreachable') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('failed to connect') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('500')
  );
}
