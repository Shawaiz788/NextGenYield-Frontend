import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { AgronomicDecisionDTO } from './api-client';
import { ScanNeedEvaluation } from './stage-guard';
import { logger } from './logger';

const NOTIF_LOG_PREFIX = 'ngy_notif_sent_v1:';
const SCHEDULED_SCAN_KEY_PREFIX = 'ngy_notif_sched_scan_v1:';
const ANDROID_CHANNEL_ID = 'nextgenyield-field-alerts';

type NotificationsModule = typeof import('expo-notifications');

let cachedNotificationsModule: NotificationsModule | null | undefined;
let handlerConfigured = false;

/**
 * Safely load expo-notifications at runtime ONLY if the native ExpoPushTokenManager
 * module is actually compiled into the current Android/iOS binary.
 * Prevents "Cannot find native module 'ExpoPushTokenManager'" in older dev builds.
 */
function getNotificationsModule(): NotificationsModule | null {
  if (Platform.OS === 'web') return null;
  if (cachedNotificationsModule !== undefined) {
    return cachedNotificationsModule;
  }
  try {
    const pushTokenMgr = requireOptionalNativeModule('ExpoPushTokenManager');
    if (!pushTokenMgr) {
      cachedNotificationsModule = null;
      logger.debug(
        '[NextGenYield:Notifications] Native ExpoPushTokenManager not in this dev build; skipping OS notifications.'
      );
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-notifications') as NotificationsModule;
    cachedNotificationsModule = mod;
    return mod;
  } catch (err) {
    cachedNotificationsModule = null;
    logger.debug('[NextGenYield:Notifications] Skipping OS notifications:', err);
    return null;
  }
}

function ensureNotificationHandler(Notifications: NotificationsModule) {
  if (handlerConfigured || Platform.OS === 'web') return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch (err) {
    logger.warn('[NextGenYield:Notifications] Could not set notification handler:', err);
  }
}

export async function requestFieldNotificationPermissions(): Promise<boolean> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return false;
  ensureNotificationHandler(Notifications);

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
        name: 'Field Alerts & Scan Reminders',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 150, 200],
        lightColor: '#16A34A',
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === 'granted') {
      return true;
    }

    const requested = await Notifications.requestPermissionsAsync();
    return requested.status === 'granted';
  } catch (err) {
    logger.warn('[NextGenYield:Notifications] Permission check failed:', err);
    return false;
  }
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function alreadyNotifiedToday(dedupKey: string): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(`${NOTIF_LOG_PREFIX}${dedupKey}`);
    return val === todayKey();
  } catch {
    return false;
  }
}

async function markNotifiedToday(dedupKey: string): Promise<void> {
  try {
    await AsyncStorage.setItem(`${NOTIF_LOG_PREFIX}${dedupKey}`, todayKey());
  } catch {
    // Non-blocking storage error
  }
}

/**
 * Automatically sends deduplicated local notifications (at most once per alert type per field per day)
 * when a field needs a growth-stage photo scan or has an urgent/high agronomic alert,
 * and schedules the next upcoming stage-transition scan reminder.
 */
export async function syncFieldNotifications(params: {
  fieldId: string;
  fieldName: string;
  isUrdu: boolean;
  scanNeed: ScanNeedEvaluation;
  decision?: AgronomicDecisionDTO | null;
}): Promise<void> {
  if (Platform.OS === 'web' || !params.fieldId) return;

  const Notifications = getNotificationsModule();
  if (!Notifications) return;

  const granted = await requestFieldNotificationPermissions();
  if (!granted) return;

  const { fieldId, fieldName, isUrdu, scanNeed, decision } = params;

  try {
    // 1. Immediate Scan-Needed Notification (deduplicated once per day per field)
    if (scanNeed.scanNeeded) {
      const scanKey = `scan:${fieldId}`;
      if (!(await alreadyNotifiedToday(scanKey))) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: isUrdu
              ? `فصل کی تصویر لیں — ${fieldName}`
              : `Time to Scan ${fieldName}`,
            body: isUrdu ? scanNeed.reasonUr : scanNeed.reasonEn,
            data: { type: 'scan_reminder', fieldId },
            ...(Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL_ID } : {}),
          },
          trigger: null,
        });
        await markNotifiedToday(scanKey);
        logger.info('[NextGenYield:Notifications]', `Dispatched scan reminder for ${fieldName}`);
      }
    }

    // 2. Urgent / High Agronomic Field Alerts (deduplicated by field + action_code + day)
    if (decision) {
      const domains = [decision.irrigation, decision.fertilizer, decision.protection, decision.harvest];
      const urgent = domains.find((d) => d.severity === 'critical') || domains.find((d) => d.severity === 'high');
      if (urgent) {
        const alertKey = `alert:${fieldId}:${urgent.action_code}`;
        if (!(await alreadyNotifiedToday(alertKey))) {
          await Notifications.scheduleNotificationAsync({
            content: {
              title: isUrdu
                ? `${fieldName}: ${urgent.title_ur}`
                : `${fieldName}: ${urgent.title_en}`,
              body: isUrdu ? urgent.advice_ur : urgent.advice_en,
              data: { type: 'field_alert', fieldId, actionCode: urgent.action_code },
              ...(Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL_ID } : {}),
            },
            trigger: null,
          });
          await markNotifiedToday(alertKey);
          logger.info('[NextGenYield:Notifications]', `Dispatched field alert (${urgent.action_code}) for ${fieldName}`);
        }
      }
    }

    // 3. Schedule Future Reminder for Next Growth Stage Transition (if upcoming in 1..25 days)
    if (scanNeed.nextTransitionDays && scanNeed.nextTransitionDays >= 1 && scanNeed.nextTransitionDays <= 25) {
      const schedStorageKey = `${SCHEDULED_SCAN_KEY_PREFIX}${fieldId}`;
      const targetTag = `${todayKey()}+${scanNeed.nextTransitionDays}`;
      const existingTag = await AsyncStorage.getItem(schedStorageKey);
      if (existingTag !== targetTag) {
        const secondsUntil = Math.max(3600, scanNeed.nextTransitionDays * 86400);
        const stageName = isUrdu
          ? scanNeed.nextTransitionStageNameUr || 'اگلے مرحلے'
          : scanNeed.nextTransitionStageNameEn || 'next stage';

        await Notifications.scheduleNotificationAsync({
          content: {
            title: isUrdu
              ? `مرحلہ چیک یاد دہانی — ${fieldName}`
              : `Growth Stage Check — ${fieldName}`,
            body: isUrdu
              ? `آپ کی گندم ${stageName} مرحلے میں داخل ہو رہی ہے۔ تصدیق کے لیے فصل کی تصویر اسکین کریں۔`
              : `Your wheat is entering ${stageName}. Scan a canopy photo to confirm the new stage.`,
            data: { type: 'scheduled_stage_check', fieldId },
            ...(Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL_ID } : {}),
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: secondsUntil,
            repeats: false,
          },
        });
        await AsyncStorage.setItem(schedStorageKey, targetTag);
      }
    }
  } catch (err) {
    logger.warn('[NextGenYield:Notifications] Sync error:', err);
  }
}
