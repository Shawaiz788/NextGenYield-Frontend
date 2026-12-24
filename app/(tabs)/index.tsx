import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  useWindowDimensions,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useApp, mapBackendFieldToFieldData } from '@/context/app-context';
import { Colors, STAGE_CONFIG, FontFamily, Spacing, Radius, CardStyle, PrimaryButtonShadow, MetricNumberStyle } from '@/constants/theme';
import { AccessibilityControls, AudioMiniPlayer } from '@/components/accessibility-bar';
import { StartCycleModal } from '@/components/start-cycle-modal';
import { DashboardFieldsSkeleton } from '@/components/skeleton-loader';
import { useFieldsQuery } from '@/hooks/use-fields';
import { useActiveCropCycleQuery } from '@/hooks/use-crop-cycles';
import { useAdvisoryRulesQuery, useFieldDecisionQuery } from '@/hooks/use-advisory';
import { formatCachedStaleLabel } from '@/services/decision-cache';
import { getBackendBaseUrl } from '@/services/api-client';
import { evaluateScanNeed } from '@/services/stage-guard';
import { syncFieldNotifications } from '@/services/notifications';
import { useObservationsQuery } from '@/hooks/use-observations';
import { useUserLocation } from '@/hooks/use-user-location';
import { useFieldWeatherQuery } from '@/hooks/use-field-weather';
import { BackendReachabilityBanner } from '@/components/backend-reachability-banner';
import { SoilPrepGuideModal } from '@/components/soil-prep-guide';
import { FarmTeamModal } from '@/components/farm-team-manager';
import { WhatIfSimulatorModal } from '@/components/what-if-simulator-modal';
import { useMyInvitationsQuery } from '@/hooks/use-employees';


export default function DashboardScreen() {
  const theme = Colors.light;
  const {
    fields,
    selectedField: contextSelectedField,
    setSelectedFieldId,
    isAuthLoading,
    isAuthenticated,
    t,
    language,
    fontMultiplier,
    playingAudioId,
    playAudio,
  } = useApp();

  const userLocation = useUserLocation(language);

  const [isStartCycleOpen, setIsStartCycleOpen] = useState(false);
  const [isSoilPrepOpen, setIsSoilPrepOpen] = useState(false);
  const [isTeamModalOpen, setIsTeamModalOpen] = useState(false);
  const [teamModalTab, setTeamModalTab] = useState<'team' | 'invitations'>('team');
  const [isWhatIfOpen, setIsWhatIfOpen] = useState(false);

  const { data: myInvitations } = useMyInvitationsQuery(isAuthenticated && !isAuthLoading);
  const pendingInvitationsCount = React.useMemo(
    () => (myInvitations || []).filter((inv) => inv.status === 'invited').length,
    [myInvitations]
  );
  const [isTraceExpanded, setIsTraceExpanded] = useState(false);
  const [isFertPlanExpanded, setIsFertPlanExpanded] = useState(false);
  const [dismissedDecisionBanner, setDismissedDecisionBanner] = useState(false);
  const [inspectedStageIndex, setInspectedStageIndex] = useState<number | null>(null);

  const fieldStrip = React.useRef<ScrollView>(null);
  const fieldOffsets = React.useRef<Record<string, number>>({});

  const {
    data: backendFields,
    isLoading: isFieldsLoading,
    isFetching: isFieldsFetching,
    isError: isFieldsError,
    error: fieldsError,
    refetch: refetchFields,
  } = useFieldsQuery(false, isAuthenticated && !isAuthLoading);

  // Unified active fields list: strictly user's own demarcated parcels
  const activeFields = React.useMemo(() => {
    const myContextFields = fields.filter((f) => (f as any).is_mine !== false && (f as any).isUserField !== false);
    if (myContextFields.length > 0) return myContextFields;
    if (backendFields && backendFields.length > 0) {
      const myBackendFields = backendFields.filter((bf) => bf.is_mine !== false);
      return myBackendFields.map((bf) =>
        mapBackendFieldToFieldData(
          bf,
          fields.find((f) => f.id === bf.field_id)
        )
      );
    }
    return [];
  }, [fields, backendFields]);

  // Only trigger refetch if there are no cached fields present
  useFocusEffect(
    React.useCallback(() => {
      if (isAuthenticated && !isAuthLoading && activeFields.length === 0) {
        refetchFields();
      }
    }, [isAuthenticated, isAuthLoading, activeFields.length, refetchFields])
  );

  const selectedField = React.useMemo(() => {
    if (contextSelectedField && contextSelectedField.id !== '') return contextSelectedField;
    if (activeFields.length > 0) return activeFields[0];
    return contextSelectedField;
  }, [contextSelectedField, activeFields]);

  const isFieldDemarcated = activeFields.length > 0;
  const { data: fieldWeather, isLoading: isWeatherLoading } = useFieldWeatherQuery(
    isFieldDemarcated ? selectedField?.coordinates?.latitude : undefined,
    isFieldDemarcated ? selectedField?.coordinates?.longitude : undefined
  );
  const isDashboardLoading =
    isAuthLoading ||
    isFieldsLoading ||
    (isFieldsFetching && activeFields.length === 0) ||
    (isAuthenticated && backendFields === undefined && !isFieldsError);
  const { data: activeCycle, isError: isCycleError, error: cycleError, refetch: refetchCycle } = useActiveCropCycleQuery(selectedField?.id);
  const { data: advisoryRules } = useAdvisoryRulesQuery();
  const { data: cycleObservations } = useObservationsQuery(activeCycle?.cycle_id);

  const isCycleActive = Boolean((activeCycle && activeCycle.is_active) || selectedField?.cycleStatus === 'active');
  const {
    decision: liveDecision,
    isServingCache: isDecisionCached,
    cachedAt: decisionCachedAt,
    isError: isDecisionError,
    error: decisionError,
    refetch: refetchDecision,
  } = useFieldDecisionQuery(selectedField?.id, isFieldDemarcated && isCycleActive);
  const useLiveEngineCard = Boolean(liveDecision && inspectedStageIndex === null);

  const timelineObservations = React.useMemo(() => {
    if (cycleObservations && cycleObservations.length > 0) {
      const baseUrl = getBackendBaseUrl();
      return cycleObservations.map((obs) => {
        const rawUri = obs.image_uri || '';
        const resolvedUri =
          rawUri.startsWith('http://') || rawUri.startsWith('https://') || rawUri.startsWith('file://') || rawUri.startsWith('data:')
            ? rawUri
            : rawUri.startsWith('/')
              ? `${baseUrl}${rawUri}`
              : rawUri;
        const rawTs = (obs as any).captured_at || obs.created_at;
        const parsedDate = rawTs ? new Date(rawTs) : null;
        const formattedDate =
          parsedDate && !Number.isNaN(parsedDate.getTime())
            ? parsedDate.toLocaleDateString(language === 'ur' ? 'ur-PK' : 'en-US', {
              month: 'short',
              day: 'numeric',
            })
            : '';
        return {
          id: obs.observation_id,
          stageIndex: obs.stage_index,
          stageName: obs.stage_name,
          confidence: obs.confidence,
          imageUri: resolvedUri,
          date: formattedDate,
        };
      });
    }
    return selectedField?.history || [];
  }, [cycleObservations, selectedField?.history, language]);

  const computedDas = React.useMemo(() => {
    const parseLocalCalendarDate = (raw: string): Date | null => {
      const trimmed = raw.trim();
      const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
      if (isoMatch) {
        return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
      }
      const dmyMatch = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/.exec(trimmed);
      if (dmyMatch) {
        const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
        const mIdx = months.indexOf(dmyMatch[2].toLowerCase());
        if (mIdx >= 0) {
          return new Date(Number(dmyMatch[3]), mIdx, Number(dmyMatch[1]));
        }
      }
      const fallback = new Date(trimmed);
      if (!isNaN(fallback.getTime())) {
        return new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate());
      }
      return null;
    };

    const rawDate =
      activeCycle?.sowing_date ||
      (selectedField?.sowingDate &&
        selectedField.sowingDate !== 'In Season' &&
        selectedField.sowingDate !== 'Not Started'
        ? selectedField.sowingDate
        : null);

    if (rawDate) {
      const sowingLocal = parseLocalCalendarDate(rawDate);
      if (sowingLocal) {
        const now = new Date();
        const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const diffDays = Math.max(
          1,
          Math.round((todayLocal.getTime() - sowingLocal.getTime()) / (1000 * 60 * 60 * 24)) + 1
        );
        const das = Math.min(diffDays, 140);
        const pct = Math.max(1, Math.min(100, Math.round((das / 140) * 100)));
        return { das, pct, label: `Day ${das} / 140 (${pct}%)` };
      }
    }

    if (selectedField?.daysAfterSowing && selectedField.daysAfterSowing > 0) {
      const das = Math.min(selectedField.daysAfterSowing, 140);
      const pct = Math.max(1, Math.min(100, Math.round((das / 140) * 100)));
      return { das, pct, label: `Day ${das} / 140 (${pct}%)` };
    }

    return { das: 1, pct: 1, label: 'Day 1 / 140 (1%)' };
  }, [activeCycle?.sowing_date, selectedField?.sowingDate, selectedField?.daysAfterSowing]);

  const activeStageIndex = React.useMemo(() => {
    if (liveDecision && typeof liveDecision.effective_stage_index === 'number') {
      return Math.max(0, Math.min(5, liveDecision.effective_stage_index));
    }
    if (timelineObservations.length > 0) {
      return timelineObservations[0].stageIndex;
    }
    if (selectedField?.currentStageIndex !== undefined && selectedField?.currentStageIndex !== null && selectedField.currentStageIndex > 0) {
      return selectedField.currentStageIndex;
    }
    if (isCycleActive && computedDas.das > 0) {
      if (computedDas.das <= 35) return 0;
      if (computedDas.das <= 65) return 1;
      if (computedDas.das <= 85) return 2;
      if (computedDas.das <= 105) return 3;
      if (computedDas.das <= 125) return 4;
      return 5;
    }
    return selectedField?.currentStageIndex || 0;
  }, [liveDecision, timelineObservations, selectedField?.currentStageIndex, isCycleActive, computedDas.das]);

  const latestObservationTimestamp = React.useMemo(() => {
    if (!cycleObservations || cycleObservations.length === 0) return null;
    // Backend returns observations ordered captured_at ASC, so pick the latest timestamp
    let latestIso: string | null = null;
    let latestMs = -1;
    for (const obs of cycleObservations) {
      const ts = obs.captured_at || obs.created_at;
      if (!ts) continue;
      const ms = Date.parse(ts);
      if (!Number.isNaN(ms) && ms > latestMs) {
        latestMs = ms;
        latestIso = ts;
      }
    }
    return latestIso;
  }, [cycleObservations]);

  const scanNeed = React.useMemo(
    () =>
      evaluateScanNeed({
        isCycleActive,
        das: computedDas.das,
        liveDecision,
        lastObservationCreatedAt: latestObservationTimestamp,
      }),
    [isCycleActive, computedDas.das, liveDecision, latestObservationTimestamp]
  );

  // Automatically dispatch deduplicated local notifications for scan reminders & urgent field alerts
  React.useEffect(() => {
    if (!isCycleActive || !selectedField?.id || selectedField.id.startsWith('field_0')) {
      return;
    }
    syncFieldNotifications({
      fieldId: selectedField.id,
      fieldName: selectedField.displayName || 'Wheat Field',
      isUrdu: language === 'ur',
      scanNeed,
      decision: liveDecision,
    });
  }, [
    isCycleActive,
    selectedField?.id,
    selectedField?.displayName,
    language,
    scanNeed,
    liveDecision,
  ]);

  const currentStage = STAGE_CONFIG[activeStageIndex];
  const displayedStageIndex = inspectedStageIndex !== null ? inspectedStageIndex : activeStageIndex;
  const displayedStage = STAGE_CONFIG[displayedStageIndex];

  const activeStageRule = React.useMemo(() => {
    if (advisoryRules && advisoryRules.length > 0) {
      return advisoryRules.find((r) => r.stage_index === displayedStageIndex);
    }
    return null;
  }, [advisoryRules, displayedStageIndex]);

  // Localized stage names
  const stageNames: Record<number, string> = {
    0: t.stage0Name,
    1: t.stage1Name,
    2: t.stage2Name,
    3: t.stage3Name,
    4: t.stage4Name,
    5: t.stage5Name,
  };

  const stageDescs: Record<number, string> = {
    0: t.stage0Desc,
    1: t.stage1Desc,
    2: t.stage2Desc,
    3: t.stage3Desc,
    4: t.stage4Desc,
    5: t.stage5Desc,
  };

  const isUrdu = language === 'ur';
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 * fontMultiplier * fontScale;
  const twoColumns = width < 360 * fontMultiplier * fontScale;
  const locationLabel = !userLocation.isLoading && !userLocation.isPermissionGranted
    ? (isUrdu ? 'مقام کی اجازت نہیں' : 'Location access off')
    : userLocation.displayText;
  const isAudioActive = playingAudioId === 'dashboard_advice';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* ─── Modern Top Header ─── */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.brandRow}>
            {!compact && (
              <View style={styles.logoCircle}>
                <MaterialCommunityIcons name="sprout" size={18} color="#FFFFFF" />
              </View>
            )}
            <View style={styles.brandTextCol}>
              <View style={styles.appNameRow}>
                <Text numberOfLines={1} style={[styles.appName, { fontSize: 15 * fontMultiplier }]}>
                  NextGenYield
                </Text>
                {!compact && (
                  <View style={styles.livePill}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveText}>AI</Text>
                  </View>
                )}
              </View>
              <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.appLocation, { fontSize: 10.5 * fontMultiplier }]}>
                {fieldWeather
                  ? `${locationLabel} · ${fieldWeather.temperatureC}°C ${fieldWeather.emoji}`
                  : locationLabel}
              </Text>
            </View>
          </View>

          <View style={styles.headerRightActions}>
            <AccessibilityControls />
            <TouchableOpacity
              onPress={() => router.push('/profile')}
              style={styles.profileAvatarBtn}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={isUrdu ? 'پروفائل' : 'Farmer profile'}>
              <View style={styles.profileAvatarCircle}>
                <Ionicons name="person" size={13} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Field Switcher Carousel */}
        {activeFields.length > 0 && (
          <ScrollView
            ref={fieldStrip}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.fieldChipsList}>
            {activeFields.map((f) => {
              const active = f.id === selectedField.id;
              const isFallow = f.cycleStatus === 'not_started';
              const varietyLabel = isFallow
                ? (language === 'ur' ? 'تیار زمین' : 'Fallow')
                : (f.wheatVariety || (isUrdu ? 'گندم' : 'Wheat'));
              const fieldName = f.displayName?.trim() || f.code;
              const detail = fieldName === f.code ? varietyLabel : `${f.code} · ${varietyLabel}`;

              return (
                <TouchableOpacity
                  key={f.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onLayout={e => { fieldOffsets.current[f.id] = e.nativeEvent.layout.x; }}
                  accessibilityLabel={`${fieldName}, ${detail}, ${f.areaAcres} ${isUrdu ? 'ایکڑ' : 'acres'}`}
                  onPress={() => {
                    setInspectedStageIndex(null);
                    setSelectedFieldId(f.id);
                    fieldStrip.current?.scrollTo({ x: fieldOffsets.current[f.id] ?? 0 });
                  }}
                  style={[styles.fieldCardChip, active && styles.fieldCardChipActive]}
                  activeOpacity={0.7}>
                  <View style={styles.fieldChipHeader}>
                    <View style={[styles.fieldStatusDot, { backgroundColor: isFallow ? '#D97706' : (active ? '#16A34A' : '#94A3B8') }]} />
                    <Text numberOfLines={1} style={[styles.fieldChipCode, active && styles.fieldChipCodeActive, { fontSize: 12 * fontMultiplier }]}>
                      {fieldName}
                    </Text>
                    <View style={[styles.acresBadge, active && styles.acresBadgeActive]}>
                      <Text style={[styles.acresText, active && styles.acresTextActive]}>
                        {f.areaAcres} {isUrdu ? 'ایکڑ' : 'ac'}
                      </Text>
                    </View>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.fieldChipVariety, active && styles.fieldChipVarietyActive, { fontSize: 11 * fontMultiplier }]}>
                    {detail}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* Quick Add Field Button */}
            <TouchableOpacity
              onPress={() => router.push('/map')}
              style={styles.addFieldChip}
              activeOpacity={0.7}>
              <Ionicons name="add" size={16} color="#16A34A" />
              <Text style={[styles.addFieldText, { fontSize: 11 * fontMultiplier }]}>
                {language === 'ur' ? 'نیا کھیت' : 'Add Field'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>

      {/* ─── Scroll Content ─── */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>

        {/* Color-Coded Category Quick Services Bar */}
        <View style={styles.quickServicesRow}>
          <TouchableOpacity
            style={[styles.quickServiceCard, twoColumns && styles.wideServiceCard]}
            activeOpacity={0.8}
            onPress={() => setIsSoilPrepOpen(true)}>
            <View style={[styles.quickServiceIconWrap, { backgroundColor: '#FEF3C7' }]}>
              <MaterialCommunityIcons name="tractor" size={20} color="#D97706" />
            </View>
            <Text style={[styles.quickServiceLabel, { fontSize: 11 * fontMultiplier }]}>
              {language === 'ur' ? 'زمین و مشینری' : 'Soil & Hire'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickServiceCard, twoColumns && styles.wideServiceCard]}
            activeOpacity={0.8}
            onPress={() => {
              setTeamModalTab(pendingInvitationsCount > 0 ? 'invitations' : 'team');
              setIsTeamModalOpen(true);
            }}>
            <View style={[styles.quickServiceIconWrap, { backgroundColor: '#E0F2FE', position: 'relative' }]}>
              <Ionicons name="people" size={19} color="#0284C7" />
              {pendingInvitationsCount > 0 && (
                <View style={styles.inviteQuickBadge}>
                  <Text style={styles.inviteQuickBadgeText}>{pendingInvitationsCount}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.quickServiceLabel, { fontSize: 11 * fontMultiplier }]}>
              {language === 'ur' ? 'فارم ٹیم' : 'Farm Team'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickServiceCard, twoColumns && styles.wideServiceCard]}
            activeOpacity={0.8}
            onPress={() => router.push('/(tabs)/marketplace' as any)}>
            <View style={[styles.quickServiceIconWrap, { backgroundColor: '#DCFCE7' }]}>
              <Ionicons name="cart" size={19} color="#16A34A" />
            </View>
            <Text style={[styles.quickServiceLabel, { fontSize: 11 * fontMultiplier }]}>
              {language === 'ur' ? 'مارکیٹ' : 'Market'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickServiceCard, twoColumns && styles.wideServiceCard]}
            activeOpacity={0.8}
            onPress={() => router.push('/(tabs)/community' as any)}>
            <View style={[styles.quickServiceIconWrap, { backgroundColor: '#F3E8FF' }]}>
              <Ionicons name="chatbubbles" size={19} color="#9333EA" />
            </View>
            <Text style={[styles.quickServiceLabel, { fontSize: 11 * fontMultiplier }]}>
              {language === 'ur' ? 'کمیونٹی' : 'Community'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Pending Farm Team Invitation Banner (Employee Perspective) */}
        {pendingInvitationsCount > 0 && (
          <TouchableOpacity
            style={styles.pendingInviteBanner}
            activeOpacity={0.85}
            onPress={() => {
              setTeamModalTab('invitations');
              setIsTeamModalOpen(true);
            }}>
            <View style={styles.pendingInviteIconCircle}>
              <Ionicons name="mail-unread" size={18} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.pendingInviteTitle}>
                {language === 'ur'
                  ? `${pendingInvitationsCount} نئے فارم ٹیم دعوت نامے`
                  : `${pendingInvitationsCount} Pending Farm Team Invitation${pendingInvitationsCount > 1 ? 's' : ''}`}
              </Text>
              <Text style={styles.pendingInviteSub}>
                {language === 'ur'
                  ? 'دعوت قبول یا مسترد کرنے کے لیے یہاں ٹیپ کریں'
                  : 'Tap to review manager details and accept or decline'}
              </Text>
            </View>
            <View style={styles.pendingInviteActionChip}>
              <Text style={styles.pendingInviteActionText}>
                {language === 'ur' ? 'جائزہ لیں' : 'Review'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="#15803D" />
            </View>
          </TouchableOpacity>
        )}

        {isDashboardLoading ? (
          /* ─── Loading State: Animated Skeletons ─── */
          <DashboardFieldsSkeleton />
        ) : isFieldsError && activeFields.length === 0 ? (
          <BackendReachabilityBanner
            isUrdu={language === 'ur'}
            error={fieldsError}
            onRetry={() => refetchFields()}
          />
        ) : !isFieldDemarcated ? (
          <View style={styles.emptyFieldsCard}>
            <View style={styles.emptyFieldsHalo}>
              <View style={styles.emptyFieldsIconCircle}>
                <MaterialCommunityIcons name="map-marker-path" size={38} color={theme.primary} />
              </View>
            </View>
            <Text accessibilityRole="header" style={[styles.emptyFieldsTitle, { fontSize: 20 * fontMultiplier }]}>
              {isUrdu ? 'اپنا پہلا کھیت شامل کریں' : 'Add your first field'}
            </Text>
            <Text style={[styles.emptyFieldsDesc, { fontSize: 14 * fontMultiplier, lineHeight: 22 * fontMultiplier }]}>
              {isUrdu
                ? 'نقشے پر اپنا کھیت تلاش کریں اور اس کی حد بندی کر کے محفوظ کریں۔'
                : 'Find your field on the map, draw its boundary and save it.'}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => router.push('/map')}
              style={[styles.emptyFieldsBtn, isUrdu && styles.reverseRow]}
              activeOpacity={0.85}>
              <Ionicons name="map-outline" size={20} color="#FFFFFF" />
              <Text style={[styles.emptyFieldsBtnText, { fontSize: 15 * fontMultiplier }]}>
                {isUrdu ? 'نقشہ کھولیں' : 'Open map'}
              </Text>
            </TouchableOpacity>

            <View style={styles.onboardingStepsList}>
              <Text style={[styles.nextStepsHeading, isUrdu && styles.rightAlign, { fontSize: 14 * fontMultiplier }]}>
                {isUrdu ? 'کھیت محفوظ کرنے کے بعد' : 'After you save your field'}
              </Text>
              {[
                {
                  en: 'Choose your wheat variety and fertilizer to start your 140-day schedule.',
                  ur: 'گندم کی قسم اور کھاد منتخب کر کے ۱۴۰ دن کا شیڈول شروع کریں۔',
                  icon: 'leaf-outline' as const,
                },
                {
                  en: 'Scan your wheat with the camera to check its growth stage.',
                  ur: 'گندم کی نشوونما کا مرحلہ جاننے کے لیے کیمرے سے فصل اسکین کریں۔',
                  icon: 'camera-outline' as const,
                },
              ].map(step => (
                <View key={step.icon} style={[styles.onboardingStepRow, isUrdu && styles.reverseRow]}>
                  <Ionicons name={step.icon} size={20} color={theme.primaryDark} />
                  <Text style={[
                    styles.onboardingStepText,
                    isUrdu && styles.rightAlign,
                    { fontSize: 13 * fontMultiplier, lineHeight: 21 * fontMultiplier },
                  ]}>
                    {isUrdu ? step.ur : step.en}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : !isCycleActive ? (
          /* ─── Fallow / Unstarted Cycle Card ─── */
          <View style={styles.fallowCard}>
            <View style={styles.fallowAccentBar} />
            <View style={styles.fallowContent}>
              <View style={styles.fallowHeader}>
                <View style={styles.fallowIconCircle}>
                  <MaterialCommunityIcons name="seed-outline" size={26} color="#D97706" />
                </View>
                <View style={{ flex: 1, marginLeft: Spacing.md }}>
                  <View style={styles.fallowBadge}>
                    <Text style={styles.fallowBadgeText}>
                      {language === 'ur' ? 'فصل شروع نہیں ہوئی' : 'Cycle not started'}
                    </Text>
                  </View>
                  <Text style={[styles.fallowTitle, { fontSize: 18 * fontMultiplier }]}>
                    {selectedField.displayName}
                  </Text>
                  <Text style={styles.fallowSub}>
                    {selectedField.areaAcres} {isUrdu ? 'ایکڑ' : 'acres'} · {selectedField.soilTexture}
                  </Text>
                </View>
              </View>

              <Text style={[styles.fallowDesc, isUrdu && styles.rightAlign, { fontSize: 14 * fontMultiplier, lineHeight: 22 * fontMultiplier }]}>
                {isUrdu
                  ? 'بوائی کی تاریخ، گندم کی قسم اور کھاد منتخب کر کے ۱۴۰ دن کا شیڈول بنائیں۔'
                  : 'Choose your sowing date, wheat variety and fertilizer to plan the next 140 days.'}
              </Text>

              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setIsStartCycleOpen(true)}
                style={[styles.startCycleButton, isUrdu && styles.reverseRow]}
                activeOpacity={0.85}>
                <MaterialCommunityIcons name="sprout" size={18} color="#FFFFFF" />
                <Text style={[styles.startCycleButtonText, { fontSize: 15 * fontMultiplier }]}>
                  {isUrdu ? 'فصل کا دورانیہ شروع کریں' : 'Start crop cycle'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setIsSoilPrepOpen(true)}
                style={[styles.soilGuideButton, isUrdu && styles.reverseRow]}
                activeOpacity={0.85}>
                <MaterialCommunityIcons name="tractor" size={18} color="#B45309" />
                <Text style={[styles.startCycleButtonText, { color: '#B45309', fontSize: 14 * fontMultiplier }]}>
                  {isUrdu ? 'زمین کی تیاری اور مشینری کا کرایہ' : 'Soil prep and rentals'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
            {/* ─── Hero Command Center: Growth Stage Card ─── */}
            <View style={styles.heroCard}>
              {/* Top accent bar matching stage color */}
              <View style={[styles.stageAccentBar, { backgroundColor: currentStage.color }]} />

              <View style={styles.heroCardContent}>
                {/* Card Meta Row */}
                <View style={styles.stageHeader}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.stageStatusPillRow}>
                      <View style={[styles.stageLiveDot, { backgroundColor: currentStage.color }]} />
                      <Text style={styles.stageCardOverline}>
                        {language === 'ur' ? 'موجودہ مرحلہ نمو' : 'CURRENT GROWTH STAGE'}
                      </Text>
                    </View>
                    <Text style={[styles.stageName, { color: currentStage.color, fontSize: 26 * fontMultiplier }]}>
                      {stageNames[displayedStageIndex]}
                    </Text>
                  </View>

                  <View style={styles.stageMeta}>
                    <View style={[styles.stageBadge, { backgroundColor: currentStage.lightBg }]}>
                      <Text style={[styles.stageBadgeText, { color: currentStage.color }]}>
                        {t.stagePrefix} {displayedStage.index + 1} {t.ofSix}
                      </Text>
                    </View>
                    <View style={styles.dasBadge}>
                      <Ionicons name="calendar-outline" size={11} color="#64748B" style={{ marginRight: 3 }} />
                      <Text style={styles.dasText}>
                        {computedDas.label}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Stage Verification Indicator (AI Vision Verified vs. Calendar/Weather Estimate) */}
                <View
                  style={[
                    styles.stageSourcePill,
                    scanNeed.isUsingEstimate ? styles.stageSourcePillEstimate : styles.stageSourcePillVerified,
                  ]}>
                  <Ionicons
                    name={scanNeed.isUsingEstimate ? 'information-circle-outline' : 'checkmark-circle'}
                    size={15}
                    color={scanNeed.isUsingEstimate ? '#B45309' : '#15803D'}
                  />
                  <Text
                    style={[
                      styles.stageSourceText,
                      scanNeed.isUsingEstimate ? { color: '#92400E' } : { color: '#166534' },
                    ]}>
                    {scanNeed.isUsingEstimate
                      ? language === 'ur'
                        ? 'اندازاً مرحلہ — حالیہ فصل کی تصویر موجود نہیں'
                        : 'Estimated Stage — No recent crop photo submitted'
                      : language === 'ur'
                        ? 'فصل کی تصویر سے تصدیق شدہ (AI ماڈل)'
                        : scanNeed.lastScanAgeDays === 0
                          ? 'Verified by Crop Photo · Today'
                          : scanNeed.lastScanAgeDays !== null
                            ? `Verified by Crop Photo · ${scanNeed.lastScanAgeDays}d ago`
                            : 'Verified by Crop Photo'}
                  </Text>
                </View>

                {/* Proactive Scan Prompt Banner when the app determines a fresh crop check is needed */}
                {scanNeed.scanNeeded && (
                  <View style={styles.scanPromptCard}>
                    <View style={styles.scanPromptLeft}>
                      <View style={styles.scanPromptIconBox}>
                        <Ionicons name="camera-outline" size={18} color="#B45309" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.scanPromptTitle}>
                          {language === 'ur' ? 'فصل کا مرحلہ چیک کریں' : 'Crop Photo Recommended'}
                        </Text>
                        <Text style={styles.scanPromptBody}>
                          {language === 'ur' ? scanNeed.reasonUr : scanNeed.reasonEn}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      onPress={() => router.push('/scan')}
                      style={styles.scanPromptBtn}
                      activeOpacity={0.85}>
                      <Ionicons name="camera" size={15} color="#FFFFFF" />
                      <Text style={styles.scanPromptBtnText}>
                        {language === 'ur' ? 'ابھی اسکین کریں' : 'Scan Crop Now'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Stage Description */}
                <Text style={[styles.stageSummaryText, { fontSize: 13.5 * fontMultiplier, lineHeight: 20 * fontMultiplier }]}>
                  {stageDescs[displayedStageIndex]}
                </Text>

                {/* Interactive 6-step connected progress bar */}
                <View style={styles.progressContainer}>
                  {/* Background track */}
                  <View style={styles.progressTrack} />
                  {/* Filled track up to current active stage */}
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${(activeStageIndex / 5) * 100}%`,
                        backgroundColor: currentStage.color,
                      },
                    ]}
                  />

                  {/* Stage Steps */}
                  <View style={styles.stepTrack}>
                    {STAGE_CONFIG.map((stage, idx) => {
                      const isPast = idx < activeStageIndex;
                      const isCurrent = idx === activeStageIndex;
                      const isSelected = idx === displayedStageIndex;

                      return (
                        <TouchableOpacity
                          key={stage.key}
                          onPress={() => setInspectedStageIndex(idx)}
                          style={styles.stepItem}
                          activeOpacity={0.7}>
                          <View
                            style={[
                              styles.stepDot,
                              isCurrent && {
                                backgroundColor: stage.color,
                                borderColor: '#FFFFFF',
                                borderWidth: 2.5,
                                width: 26,
                                height: 26,
                                borderRadius: 13,
                                shadowColor: stage.color,
                                shadowOffset: { width: 0, height: 2 },
                                shadowOpacity: 0.35,
                                shadowRadius: 4,
                                elevation: 4,
                              },
                              isPast && { backgroundColor: theme.primary },
                              !isPast && !isCurrent && { backgroundColor: '#E2E8F0' },
                              isSelected && !isCurrent && { borderWidth: 2, borderColor: stage.color },
                            ]}>
                            {isPast ? (
                              <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                            ) : (
                              <Text style={[styles.stepDotNum, isCurrent && { color: '#FFFFFF' }]}>
                                {idx + 1}
                              </Text>
                            )}
                          </View>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.stepLabel,
                              isCurrent && { color: stage.color, fontFamily: FontFamily.bold },
                              isSelected && !isCurrent && { color: '#0F172A', fontFamily: FontFamily.semiBold },
                              { fontSize: 9.5 * fontMultiplier },
                            ]}>
                            {language === 'ur' ? `${idx + 1}` : stage.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* ─── Regional Weather & Forecast Grid ─── */}
                <View style={styles.telemetryGrid}>
                  {/* 1. Temperature */}
                  <View style={styles.telemetryItem}>
                    <View style={[styles.telemetryIcon, { backgroundColor: '#FEF3C7' }]}>
                      <Ionicons name="thermometer" size={15} color="#D97706" />
                    </View>
                    <Text numberOfLines={1} style={[styles.telemetryValue, { fontSize: 12.5 * fontMultiplier }]}>
                      {fieldWeather ? `${fieldWeather.temperatureC}°C` : isWeatherLoading ? '...' : '--'}
                    </Text>
                    <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.telemetryLabel, { fontSize: 9.5 * fontMultiplier }]}>
                      {fieldWeather
                        ? (language === 'ur' ? fieldWeather.conditionUr : fieldWeather.conditionEn)
                        : (language === 'ur' ? 'درجہ حرارت' : 'Temp')}
                    </Text>
                  </View>

                  <View style={styles.telemetryDivider} />

                  {/* 2. Humidity */}
                  <View style={styles.telemetryItem}>
                    <View style={[styles.telemetryIcon, { backgroundColor: '#EDE9FE' }]}>
                      <Ionicons name="water-outline" size={15} color="#7C3AED" />
                    </View>
                    <Text numberOfLines={1} style={[styles.telemetryValue, { fontSize: 12.5 * fontMultiplier }]}>
                      {fieldWeather ? `${fieldWeather.humidityPct}%` : isWeatherLoading ? '...' : '--'}
                    </Text>
                    <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.telemetryLabel, { fontSize: 9.5 * fontMultiplier }]}>
                      {language === 'ur' ? 'نمی' : 'Humidity'}
                    </Text>
                  </View>

                  <View style={styles.telemetryDivider} />

                  {/* 3. Wind Speed */}
                  <View style={styles.telemetryItem}>
                    <View style={[styles.telemetryIcon, { backgroundColor: '#E0F2FE' }]}>
                      <MaterialCommunityIcons name="weather-windy" size={15} color="#0284C7" />
                    </View>
                    <Text numberOfLines={1} style={[styles.telemetryValue, { fontSize: 12.5 * fontMultiplier }]}>
                      {fieldWeather ? `${fieldWeather.windSpeedKmh} km/h` : isWeatherLoading ? '...' : '--'}
                    </Text>
                    <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.telemetryLabel, { fontSize: 9.5 * fontMultiplier }]}>
                      {fieldWeather
                        ? (language === 'ur' ? fieldWeather.windLabelUr : fieldWeather.windLabelEn)
                        : (language === 'ur' ? 'ہوا' : 'Wind')}
                    </Text>
                  </View>

                  <View style={styles.telemetryDivider} />

                  {/* 4. Rain / Weather Prediction */}
                  <View style={styles.telemetryItem}>
                    <View style={[styles.telemetryIcon, { backgroundColor: '#DCFCE7' }]}>
                      <Ionicons name="rainy-outline" size={15} color="#16A34A" />
                    </View>
                    <Text numberOfLines={1} style={[styles.telemetryValue, { fontSize: 12.5 * fontMultiplier }]}>
                      {fieldWeather ? `${fieldWeather.rainProbabilityPct}%` : isWeatherLoading ? '...' : '--'}
                    </Text>
                    <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.telemetryLabel, { fontSize: 9.5 * fontMultiplier }]}>
                      {fieldWeather
                        ? (fieldWeather.fiveDayMaxRainPct >= 40
                          ? (language === 'ur' ? 'بارش کا امکان' : 'Rain Likely')
                          : (language === 'ur' ? '5 دن خشک' : '5-Day Dry'))
                        : (language === 'ur' ? 'بارش' : 'Rain')}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* ─── Actionable Advice ("What to do right now") ─── */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeadingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sectionHeading, { fontSize: 18 * fontMultiplier }]}>
                    {t.whatToDoNow}
                  </Text>
                  <Text style={[styles.sectionSub, { fontSize: 12 * fontMultiplier }]}>
                    {t.guidanceFor} {stageNames[displayedStageIndex]}
                  </Text>
                </View>

                {/* Voice Audio & What-If Simulator Buttons */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => setIsWhatIfOpen(true)}
                    style={styles.whatIfHeaderBtn}
                    activeOpacity={0.8}>
                    <Ionicons name="flask-outline" size={14} color="#0284C7" />
                    <Text style={styles.whatIfHeaderBtnText}>
                      {language === 'ur' ? 'سمیولیٹر' : 'What-If'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      if (useLiveEngineCard && liveDecision) {
                        playAudio('dashboard_advice', isUrdu ? liveDecision.audio_script_ur : liveDecision.audio_script_en);
                        return;
                      }
                      const stageTitle = stageNames[displayedStageIndex] || 'Wheat';
                      const irrigationText = isUrdu
                        ? (activeStageRule?.irrigation_advice_ur || activeStageRule?.water_recommendation || selectedField.advisory.irrigationGuidance)
                        : (activeStageRule?.irrigation_advice_en || activeStageRule?.water_recommendation || selectedField.advisory.irrigationGuidance);
                      const fertilizerText = isUrdu
                        ? (activeStageRule?.nutrient_advice_ur || selectedField.advisory.nutrientGuidance)
                        : (activeStageRule?.nutrient_advice_en || (activeStageRule?.critical_nutrient && activeStageRule?.critical_nutrient !== 'undefined' ? `${activeStageRule.critical_nutrient} — ${activeStageRule.primary_action}` : null) || selectedField.advisory.nutrientGuidance);
                      const diseaseAlert = activeStageRule?.risk_alerts?.[0];
                      const diseaseText = diseaseAlert
                        ? (typeof diseaseAlert === 'string' ? diseaseAlert : (diseaseAlert.desc || diseaseAlert.title))
                        : (selectedField.advisory.riskAlerts?.[0] || 'Inspect leaves for early rust spots.');
                      const fullSpeech = isUrdu
                        ? (activeStageRule?.audio_script_ur || `فصل کا مرحلہ: ${stageTitle}۔ آبپاشی کی رہنمائی: ${irrigationText}۔ کھاد کا مشورہ: ${fertilizerText}۔ بیماری سے بچاؤ: ${diseaseText}`)
                        : `Current growth stage: ${stageTitle}. Water advice: ${irrigationText}. Fertilizer advice: ${fertilizerText}. Disease watch: ${diseaseText}`;
                      playAudio('dashboard_advice', fullSpeech);
                    }}
                    style={[styles.voiceButton, isAudioActive && styles.voiceButtonActive]}
                    activeOpacity={0.8}>
                    <Ionicons
                      name={isAudioActive ? 'volume-high' : 'volume-medium-outline'}
                      size={16}
                      color={isAudioActive ? '#FFFFFF' : '#15803D'}
                    />
                    <Text style={[styles.voiceButtonText, isAudioActive && styles.voiceButtonTextActive]}>
                      {isAudioActive ? t.stop : (language === 'ur' ? 'سنیں' : 'Listen')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Offline Cached Decision / Degraded Weather Notices (Report UC-6 & §4.4.2) */}
              {isDecisionCached && decisionCachedAt && (
                <View style={styles.cachedStalePill}>
                  <Ionicons name="time-outline" size={14} color="#B45309" />
                  <Text style={styles.cachedStaleText}>
                    {formatCachedStaleLabel(decisionCachedAt, language === 'ur')}
                  </Text>
                </View>
              )}
              {isDecisionError && !dismissedDecisionBanner && (
                <View style={{ marginBottom: 10 }}>
                  <BackendReachabilityBanner
                    isUrdu={language === 'ur'}
                    error={decisionError}
                    onRetry={() => refetchDecision()}
                    style={{ marginHorizontal: 0, marginVertical: 4 }}
                  />
                  {isDecisionCached && (
                    <TouchableOpacity onPress={() => setDismissedDecisionBanner(true)} style={{ alignSelf: 'flex-end', paddingVertical: 4 }}>
                      <Text style={{ fontSize: 11.5, fontFamily: FontFamily.bold, color: '#16A34A' }}>
                        {language === 'ur' ? 'آف لائن محفوظ مشورے کے ساتھ جاری رکھیں' : 'Continue Offline with Cached Advice'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              {useLiveEngineCard && liveDecision?.degraded_notice_en && (
                <View style={styles.degradedNoticeBox}>
                  <Ionicons name="cloud-offline-outline" size={15} color="#B45309" />
                  <Text style={styles.degradedNoticeText}>
                    {language === 'ur' ? liveDecision.degraded_notice_ur : liveDecision.degraded_notice_en}
                  </Text>
                </View>
              )}

              <View style={styles.adviceList}>
                {/* 1. Irrigation Advice Card */}
                <View style={styles.irrigationCard}>
                  <View style={styles.adviceHeaderRow}>
                    <View style={styles.adviceIconWrapBlue}>
                      <Ionicons name="water" size={18} color="#0284C7" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <View style={styles.priorityBadgeBlue}>
                        <Text style={styles.priorityTextBlue}>
                          {useLiveEngineCard && liveDecision
                            ? liveDecision.irrigation.action_code.replace(/_/g, ' ')
                            : 'CRITICAL WATERING WINDOW'}
                        </Text>
                      </View>
                      <Text style={[styles.adviceTitle, { fontSize: 15 * fontMultiplier }]}>
                        {useLiveEngineCard && liveDecision
                          ? (language === 'ur' ? liveDecision.irrigation.title_ur : liveDecision.irrigation.title_en)
                          : t.irrigation}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.adviceBody, { fontSize: 13 * fontMultiplier, lineHeight: 19 * fontMultiplier }]}>
                    {useLiveEngineCard && liveDecision
                      ? (language === 'ur' ? liveDecision.irrigation.advice_ur : liveDecision.irrigation.advice_en)
                      : (language === 'ur'
                        ? (activeStageRule?.irrigation_advice_ur || activeStageRule?.water_recommendation || selectedField.advisory.irrigationGuidance)
                        : (activeStageRule?.irrigation_advice_en || activeStageRule?.water_recommendation || selectedField.advisory.irrigationGuidance))}
                  </Text>
                  {useLiveEngineCard && liveDecision?.irrigation.optimal_window && (
                    <View style={styles.windowPillRow}>
                      <Ionicons name="calendar-outline" size={13} color="#0284C7" />
                      <Text style={styles.windowPillText}>
                        {language === 'ur'
                          ? `بہترین دن: ${liveDecision.irrigation.optimal_window.best_label_ur}`
                          : `Best 7-Day Window: ${liveDecision.irrigation.optimal_window.best_label_en}`}
                      </Text>
                    </View>
                  )}
                </View>

                {/* 2. Fertilizer Advice Card */}
                <View style={styles.fertilizerCard}>
                  <View style={styles.adviceHeaderRow}>
                    <View style={styles.adviceIconWrapGreen}>
                      <Ionicons name="nutrition" size={18} color="#16A34A" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <View style={styles.priorityBadgeGreen}>
                        <Text style={styles.priorityTextGreen}>
                          {useLiveEngineCard && liveDecision
                            ? liveDecision.fertilizer.action_code.replace(/_/g, ' ')
                            : 'NUTRIENT MANAGEMENT'}
                        </Text>
                      </View>
                      <Text style={[styles.adviceTitle, { fontSize: 15 * fontMultiplier }]}>
                        {useLiveEngineCard && liveDecision
                          ? (language === 'ur' ? liveDecision.fertilizer.title_ur : liveDecision.fertilizer.title_en)
                          : t.fertilizer}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.adviceBody, { fontSize: 13 * fontMultiplier, lineHeight: 19 * fontMultiplier }]}>
                    {useLiveEngineCard && liveDecision
                      ? (language === 'ur' ? liveDecision.fertilizer.advice_ur : liveDecision.fertilizer.advice_en)
                      : (language === 'ur'
                        ? (activeStageRule?.nutrient_advice_ur || selectedField.advisory.nutrientGuidance)
                        : (activeStageRule?.nutrient_advice_en || (activeStageRule?.critical_nutrient && activeStageRule?.critical_nutrient !== 'undefined' ? `${activeStageRule.critical_nutrient} — ${activeStageRule.primary_action}` : null) || selectedField.advisory.nutrientGuidance))}
                  </Text>
                  {useLiveEngineCard && liveDecision?.fertilizer_plan && (
                    <View style={styles.fertPlanBox}>
                      <TouchableOpacity
                        onPress={() => setIsFertPlanExpanded((v) => !v)}
                        style={[
                          styles.fertPlanHeader,
                          !isFertPlanExpanded && { borderBottomWidth: 0 },
                        ]}
                        activeOpacity={0.75}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fertPlanHeaderTitle}>
                            {language === 'ur'
                              ? `پوری فصل کے لیے کھاد (${liveDecision.fertilizer_plan.area_acres} ایکڑ)`
                              : `Season Fertilizer Needed (${liveDecision.fertilizer_plan.area_acres} acres)`}
                          </Text>
                          {!isFertPlanExpanded && (
                            <Text style={styles.fertPlanHeaderSub}>
                              {language === 'ur'
                                ? `تخمینی لاگت: PKR ${Math.round(liveDecision.fertilizer_plan.estimated_total_cost_pkr).toLocaleString()} · تفصیل دیکھیں`
                                : `Est. PKR ${Math.round(liveDecision.fertilizer_plan.estimated_total_cost_pkr).toLocaleString()} · Tap to view bags`}
                            </Text>
                          )}
                        </View>
                        <Ionicons
                          name={isFertPlanExpanded ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color="#15803D"
                        />
                      </TouchableOpacity>

                      {isFertPlanExpanded && (
                        <>
                          <View style={styles.fertBagsList}>
                            {liveDecision.fertilizer_plan.bags_summary.map((b) => (
                              <View key={b.product_key} style={styles.fertBagRow}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.fertBagName}>
                                    {language === 'ur' ? b.name_ur : b.name_en}
                                  </Text>
                                  <Text style={styles.fertBagPerAcre}>
                                    {language === 'ur'
                                      ? `${b.bags_per_acre} بوری فی ایکڑ`
                                      : `${b.bags_per_acre} bags per acre`}
                                  </Text>
                                </View>
                                <View style={styles.fertBagTotalPill}>
                                  <Text style={styles.fertBagTotalText}>
                                    {language === 'ur'
                                      ? `${b.total_bags} بوریاں`
                                      : `${b.total_bags} bags`}
                                  </Text>
                                </View>
                              </View>
                            ))}
                          </View>

                          <View style={styles.fertCostFooter}>
                            <Text style={styles.fertCostLabel}>
                              {language === 'ur' ? 'تخمینی کل لاگت' : 'Estimated Total Cost'}
                            </Text>
                            <View style={{ alignItems: 'flex-end' }}>
                              <Text style={styles.fertCostValue}>
                                PKR {Math.round(liveDecision.fertilizer_plan.estimated_total_cost_pkr).toLocaleString()}
                              </Text>
                              <Text style={styles.fertCostPerAcre}>
                                {language === 'ur'
                                  ? `تقریباً ${Math.round(liveDecision.fertilizer_plan.estimated_cost_per_acre_pkr).toLocaleString()} روپے فی ایکڑ`
                                  : `~PKR ${Math.round(liveDecision.fertilizer_plan.estimated_cost_per_acre_pkr).toLocaleString()} per acre`}
                              </Text>
                            </View>
                          </View>
                        </>
                      )}
                    </View>
                  )}
                </View>

                {/* 3. Disease / Protection Card */}
                <View style={styles.diseaseCard}>
                  <View style={styles.adviceHeaderRow}>
                    <View style={styles.adviceIconWrapAmber}>
                      <Ionicons name="warning" size={18} color="#D97706" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <View style={styles.priorityBadgeAmber}>
                        <Text style={styles.priorityTextAmber}>
                          {useLiveEngineCard && liveDecision
                            ? liveDecision.protection.action_code.replace(/_/g, ' ')
                            : 'ACTIVE SCOUTING ALERT'}
                        </Text>
                      </View>
                      <Text style={[styles.adviceTitle, { fontSize: 15 * fontMultiplier }]}>
                        {useLiveEngineCard && liveDecision
                          ? (language === 'ur' ? liveDecision.protection.title_ur : liveDecision.protection.title_en)
                          : t.diseaseWatch}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.adviceBody, { fontSize: 13 * fontMultiplier, lineHeight: 19 * fontMultiplier }]}>
                    {useLiveEngineCard && liveDecision
                      ? (language === 'ur' ? liveDecision.protection.advice_ur : liveDecision.protection.advice_en)
                      : (() => {
                        const alertItem = activeStageRule?.risk_alerts?.[0];
                        if (alertItem) {
                          if (typeof alertItem === 'string') return alertItem;
                          return alertItem.desc ? `${alertItem.title}: ${alertItem.desc}` : alertItem.title;
                        }
                        return language === 'ur'
                          ? 'پتوں پر زرد کنگی (دھبے / پاؤڈر) کا معائنہ کریں اور صبح کی دھند میں روزانہ چیک کریں۔'
                          : (selectedField.advisory.riskAlerts?.[0] || 'Inspect leaves for early rust spots.');
                      })()}
                  </Text>
                </View>

                {/* Collapsible "Why this recommendation?" Rationale Card */}
                {useLiveEngineCard && liveDecision && (
                  <View style={styles.traceContainer}>
                    <TouchableOpacity
                      onPress={() => setIsTraceExpanded((v) => !v)}
                      style={styles.traceToggleRow}
                      activeOpacity={0.75}>
                      <View style={styles.traceHeaderLeft}>
                        <View style={styles.traceIconBadge}>
                          <Ionicons name="sparkles-outline" size={14} color="#16A34A" />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.traceToggleText}>
                            {language === 'ur' ? 'یہ مشورہ کیوں؟' : 'Why this recommendation?'}
                          </Text>
                          <Text style={styles.traceToggleSub}>
                            {language === 'ur'
                              ? 'موسم اور فصل کی حالت پر مبنی تفصیل'
                              : 'Based on weather & crop conditions'}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.traceChevronPill}>
                        <Ionicons
                          name={isTraceExpanded ? 'chevron-up' : 'chevron-down'}
                          size={15}
                          color="#15803D"
                        />
                      </View>
                    </TouchableOpacity>

                    {isTraceExpanded && (() => {
                      const etc = liveDecision.computed_indices.etc_mm_day;
                      const gust = liveDecision.computed_indices.max_gust_48h_kmh;
                      const vpd = liveDecision.computed_indices.vpd_kpa;

                      const waterNeedLabel =
                        etc < 2.5
                          ? (language === 'ur' ? 'کم' : 'Low')
                          : etc <= 4.5
                            ? (language === 'ur' ? 'درمیانی' : 'Moderate')
                            : (language === 'ur' ? 'زیادہ' : 'High');

                      const windLabel =
                        gust < 20
                          ? (language === 'ur' ? 'ہلکی · اسپرے محفوظ' : 'Calm · Safe to spray')
                          : gust <= 35
                            ? (language === 'ur' ? 'تیز ہوا · احتیاط' : 'Breezy · Use caution')
                            : (language === 'ur' ? 'تیز آندھی · اسپرے نہ کریں' : 'Too windy · Avoid spray');

                      const moistureLabel =
                        vpd === null || vpd === undefined
                          ? (language === 'ur' ? 'معمول کے مطابق' : 'Normal')
                          : vpd < 0.6
                            ? (language === 'ur' ? 'مرطوب · کنگی کا خطرہ' : 'Humid · Watch for rust')
                            : vpd <= 1.6
                              ? (language === 'ur' ? 'مناسب نمی' : 'Comfortable')
                              : (language === 'ur' ? 'خشک ہوا' : 'Dry air');

                      return (
                        <View style={styles.traceBody}>
                          {/* Plain-Language Field & Weather Summary */}
                          <View style={styles.traceMetricsGrid}>
                            <View style={styles.traceMetricTile}>
                              <Text style={styles.traceMetricLabel}>
                                {language === 'ur' ? 'پانی کی ضرورت' : 'Crop Water Need'}
                              </Text>
                              <Text style={styles.traceMetricValue}>{waterNeedLabel}</Text>
                            </View>
                            <View style={styles.traceMetricTile}>
                              <Text style={styles.traceMetricLabel}>
                                {language === 'ur' ? 'فصل کی عمر' : 'Crop Age'}
                              </Text>
                              <Text style={styles.traceMetricValue}>
                                {language === 'ur'
                                  ? `دن ${computedDas.das} از 140`
                                  : `Day ${computedDas.das} of 140`}
                              </Text>
                            </View>
                            <View style={styles.traceMetricTile}>
                              <Text style={styles.traceMetricLabel}>
                                {language === 'ur' ? 'ہوا کی صورتحال' : 'Wind Condition'}
                              </Text>
                              <Text style={styles.traceMetricValue}>{windLabel}</Text>
                            </View>
                            <View style={styles.traceMetricTile}>
                              <Text style={styles.traceMetricLabel}>
                                {language === 'ur' ? 'ہوا میں نمی' : 'Air Moisture'}
                              </Text>
                              <Text style={styles.traceMetricValue}>{moistureLabel}</Text>
                            </View>
                          </View>

                          {/* Plain Stage Rationale Summary */}
                          <View style={styles.traceFusionBox}>
                            <Text style={styles.traceFusionNote}>
                              {language === 'ur'
                                ? liveDecision.stage_fusion.fusion_note_ur
                                : liveDecision.stage_fusion.fusion_note_en}
                            </Text>
                          </View>
                        </View>
                      );
                    })()}
                  </View>
                )}
              </View>
            </View>

            {/* ─── Field History Timeline ─── */}
            <View style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sectionHeading, { fontSize: 18 * fontMultiplier }]}>{t.fieldHistory}</Text>
                  <Text style={[styles.sectionSub, { fontSize: 12 * fontMultiplier }]}>
                    {(activeCycle?.wheat_variety || selectedField.wheatVariety)} · {language === 'ur' ? 'بوائی' : 'Sown'} {(activeCycle?.sowing_date || selectedField.sowingDate)}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => router.push('/field-profile')}
                  style={styles.textLinkBtn}
                  activeOpacity={0.7}>
                  <Text style={[styles.textLink, { fontSize: 13 * fontMultiplier }]}>{t.viewFullDetails}</Text>
                  <Ionicons name="arrow-forward" size={14} color={Colors.light.primary} style={{ marginLeft: 4 }} />
                </TouchableOpacity>
              </View>

              {/* Timeline entries */}
              <View style={styles.historyTimeline}>
                {timelineObservations.length === 0 ? (
                  <View style={styles.emptyTimelineBox}>
                    <View style={styles.emptyTimelineIconCircle}>
                      <Ionicons name="camera-outline" size={24} color="#16A34A" />
                    </View>
                    <Text style={[styles.emptyTimelineText, { fontSize: 13 * fontMultiplier }]}>
                      {language === 'ur'
                        ? 'ابھی تک کوئی تصویر محفوظ نہیں ہوئی۔ پہلی تصویر اسکین کریں۔'
                        : 'No canopy photos recorded yet. Capture your first scan to log growth progress!'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => router.push('/scan')}
                      style={styles.emptyTimelineCta}
                      activeOpacity={0.8}>
                      <Ionicons name="scan" size={15} color="#16A34A" />
                      <Text style={styles.emptyTimelineCtaText}>
                        {language === 'ur' ? 'ابھی اسکین کریں' : 'Scan Canopy Now'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  timelineObservations.map((item, idx) => (
                    <View key={item.id} style={styles.historyItem}>
                      {/* Timeline dot + line */}
                      <View style={styles.historyDotCol}>
                        <View style={[styles.historyDot, { backgroundColor: STAGE_CONFIG[item.stageIndex]?.color || theme.primary }]} />
                        {idx < timelineObservations.length - 1 && <View style={styles.historyLine} />}
                      </View>

                      {/* Entry content */}
                      <View style={styles.historyContent}>
                        <View style={styles.historyRow}>
                          {item.imageUri ? (
                            <Image source={{ uri: item.imageUri }} style={styles.photoThumb} />
                          ) : null}
                          <View style={styles.historyMeta}>
                            <Text style={[styles.historyStage, { fontSize: 14 * fontMultiplier }]}>
                              {language === 'ur' ? stageNames[item.stageIndex] : item.stageName}
                            </Text>
                            <Text style={styles.historyDate}>{item.date}</Text>
                          </View>
                          <View style={styles.confidenceChip}>
                            <Text style={styles.confidenceChipText}>
                              {(item.confidence * 100).toFixed(0)}% Match
                            </Text>
                          </View>
                        </View>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </View>
          </>
        )}

        <View style={{ height: Spacing.xxxl }} />
      </ScrollView>

      {/* Floating Audio Mini-Player */}
      <AudioMiniPlayer />

      {/* Start Crop Cycle Modal */}
      {isStartCycleOpen && (
        <StartCycleModal
          visible={isStartCycleOpen}
          field={selectedField}
          onClose={() => setIsStartCycleOpen(false)}
        />
      )}

      {/* Soil Pre-processing Guide & Machinery Hire Modal */}
      <SoilPrepGuideModal
        visible={isSoilPrepOpen}
        onClose={() => setIsSoilPrepOpen(false)}
        onStartCycle={() => setIsStartCycleOpen(true)}
      />

      {/* Farm Team & Employee Delegation Modal */}
      <FarmTeamModal
        visible={isTeamModalOpen}
        initialTab={teamModalTab}
        onClose={() => setIsTeamModalOpen(false)}
      />

      {/* Interactive Deterministic What-If Scenario Simulator */}
      {isWhatIfOpen && (
        <WhatIfSimulatorModal
          visible={isWhatIfOpen}
          onClose={() => setIsWhatIfOpen(false)}
          initialField={{
            wheatVariety: selectedField?.wheatVariety,
            soilTexture: selectedField?.soilTexture,
            areaAcres: selectedField?.areaAcres,
            currentStageIndex: activeStageIndex,
            fertilizerCompany: selectedField?.fertilizerCompany,
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  // ─── Header ───────────────────────────────
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
    gap: 8,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  profileAvatarBtn: {
    padding: 1,
  },
  profileAvatarCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#DCFCE7',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  brandTextCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  logoCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 2,
    flexShrink: 0,
  },
  appNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  appName: {
    flexShrink: 1,
    fontFamily: FontFamily.extraBold,
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    gap: 3,
  },
  liveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#16A34A',
  },
  liveText: {
    fontFamily: FontFamily.bold,
    fontSize: 8.5,
    color: '#15803D',
    letterSpacing: 0.2,
  },
  appLocation: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 1,
  },

  // Field selector carousel
  fieldChipsList: {
    gap: Spacing.sm,
    paddingBottom: 2,
    alignItems: 'center',
  },
  fieldCardChip: {
    maxWidth: 235,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    minWidth: 130,
  },
  fieldCardChipActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  fieldChipHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fieldStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  fieldChipCode: {
    flexShrink: 1,
    fontFamily: FontFamily.bold,
    color: '#334155',
  },
  fieldChipCodeActive: {
    color: '#15803D',
  },
  acresBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 'auto',
  },
  acresBadgeActive: {
    backgroundColor: '#DCFCE7',
  },
  acresText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    color: '#64748B',
  },
  acresTextActive: {
    color: '#15803D',
  },
  fieldChipVariety: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 2,
    marginLeft: 13,
  },
  fieldChipVarietyActive: {
    color: '#166534',
    fontFamily: FontFamily.semiBold,
  },
  addFieldChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 14,
    borderRadius: Radius.md,
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    borderStyle: 'dashed',
    gap: 4,
  },
  addFieldText: {
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },

  // ─── Scroll Content ───────────────────────
  scroll: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.lg,
  },
  quickServicesRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  quickServiceCard: {
    flexGrow: 1,
    flexBasis: '21%',
    ...CardStyle,
    borderRadius: Radius.md,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 72,
  },
  wideServiceCard: { flexBasis: '45%' },
  quickServiceIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  quickServiceLabel: {
    textAlign: 'center',
    fontFamily: FontFamily.semiBold,
    color: Colors.light.textBody,
  },

  // ─── Empty Fields State ──────────────────
  emptyFieldsCard: {
    ...CardStyle,
    borderRadius: Radius.xl,
    borderColor: Colors.light.primaryBorderSubtle,
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 24,
    backgroundColor: '#FFFFFF',
  },
  emptyFieldsHalo: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(22, 163, 74, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyFieldsIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#BBF7D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyFieldsTitle: {
    fontFamily: FontFamily.extraBold,
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.3,
  },
  emptyFieldsDesc: {
    fontFamily: FontFamily.regular,
    color: Colors.light.textCaption,
    textAlign: 'center',
    marginBottom: 20,
    maxWidth: 340,
  },
  reverseRow: { flexDirection: 'row-reverse' },
  rightAlign: { textAlign: 'right', writingDirection: 'rtl' },
  onboardingStepsList: {
    width: '100%',
    gap: 12,
    marginTop: Spacing.xxl,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: Spacing.lg,
  },
  nextStepsHeading: {
    fontFamily: FontFamily.bold,
    color: Colors.light.text,
  },
  onboardingStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  onboardingStepText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    color: Colors.light.textBody,
  },
  emptyFieldsBtn: {
    gap: Spacing.sm,
    width: '100%',
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 15,
    paddingHorizontal: 24,
    borderRadius: Radius.md,
    ...PrimaryButtonShadow,
  },
  emptyFieldsBtnText: {
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },

  emptyTimelineBox: {
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTimelineIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTimelineText: {
    fontFamily: FontFamily.medium,
    color: Colors.light.textCaption,
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 19,
  },
  emptyTimelineCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.primarySubtle,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorderSubtle,
    marginTop: 4,
  },
  emptyTimelineCtaText: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    color: '#15803D',
  },

  // ─── Fallow Card ──────────────────────────
  fallowCard: {
    ...CardStyle,
    borderColor: '#FED7AA',
    overflow: 'hidden',
    padding: 0,
  },
  fallowAccentBar: {
    height: 5,
    backgroundColor: '#D97706',
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
  },
  fallowContent: {
    padding: 18,
  },
  fallowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  fallowIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallowBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 4,
  },
  fallowBadgeText: {
    fontFamily: FontFamily.extraBold,
    fontSize: 10,
    color: '#B45309',
    letterSpacing: 0.5,
  },
  fallowTitle: {
    fontFamily: FontFamily.extraBold,
    color: '#0F172A',
  },
  fallowSub: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  fallowDesc: {
    fontFamily: FontFamily.regular,
    color: '#475569',
    lineHeight: 20,
    marginBottom: Spacing.lg,
  },
  soilGuideButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    minHeight: 48,
  },
  startCycleButton: {
    gap: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 14,
    borderRadius: Radius.md,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  startCycleButtonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },

  // ─── Hero Command Stage Card ──────────────
  heroCard: {
    ...CardStyle,
    borderRadius: Radius.xl,
    overflow: 'hidden',
  },
  stageAccentBar: {
    height: 5,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
  },
  heroCardContent: {
    padding: Spacing.xl,
  },
  stageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.xs,
  },
  stageStatusPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stageLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stageCardOverline: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    color: '#64748B',
    letterSpacing: 0.5,
  },
  stageName: {
    fontFamily: FontFamily.extraBold,
    marginTop: 2,
    letterSpacing: -0.5,
  },
  stageMeta: {
    alignItems: 'flex-end',
    gap: 5,
  },
  stageBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  stageBadgeText: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
  },
  dasBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  dasText: {
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    fontSize: 11,
    color: '#475569',
  },
  stageSummaryText: {
    fontFamily: FontFamily.regular,
    color: '#334155',
    marginVertical: Spacing.sm,
  },

  // 6-step progress container
  progressContainer: {
    position: 'relative',
    paddingTop: 16,
    paddingBottom: 4,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  progressTrack: {
    position: 'absolute',
    top: 29,
    left: 18,
    right: 18,
    height: 4,
    backgroundColor: '#E2E8F0',
    borderRadius: 2,
  },
  progressFill: {
    position: 'absolute',
    top: 29,
    left: 18,
    height: 4,
    borderRadius: 2,
  },
  stepTrack: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepItem: {
    alignItems: 'center',
    flex: 1,
  },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
    zIndex: 2,
  },
  stepDotNum: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
    color: '#64748B',
  },
  stepLabel: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    textAlign: 'center',
  },

  // Telemetry vitals mini grid
  telemetryGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    paddingHorizontal: 6,
    paddingVertical: 10,
    marginTop: Spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  telemetryItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 0,
    paddingHorizontal: 2,
    overflow: 'hidden',
  },
  telemetryIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  telemetryValue: {
    ...MetricNumberStyle,
    fontSize: 14,
    color: '#0F172A',
    textAlign: 'center',
  },
  telemetryLabel: {
    fontFamily: FontFamily.medium,
    color: Colors.light.textCaption,
    marginTop: 2,
    textAlign: 'center',
  },
  telemetryDivider: {
    width: 1,
    height: 36,
    backgroundColor: '#E2E8F0',
  },

  // ─── Section Card ─────────────────────────
  sectionCard: {
    ...CardStyle,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  sectionHeading: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  sectionSub: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 2,
  },
  voiceButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.sm,
    gap: 5,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  voiceButtonActive: {
    backgroundColor: '#15803D',
    borderColor: '#15803D',
  },
  voiceButtonText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#15803D',
  },
  voiceButtonTextActive: {
    color: '#FFFFFF',
  },

  // ─── Redesigned Actionable Advice Cards ───
  adviceList: {
    gap: Spacing.md,
  },
  irrigationCard: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
    borderWidth: 1.5,
    borderRadius: Radius.md,
    padding: 14,
  },
  fertilizerCard: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    borderWidth: 1.5,
    borderRadius: Radius.md,
    padding: 14,
  },
  diseaseCard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1.5,
    borderRadius: Radius.md,
    padding: 14,
  },
  adviceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  adviceIconWrapBlue: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0284C7',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  adviceIconWrapGreen: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  adviceIconWrapAmber: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#D97706',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  priorityBadgeBlue: {
    alignSelf: 'flex-start',
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginBottom: 2,
  },
  priorityTextBlue: {
    fontFamily: FontFamily.extraBold,
    fontSize: 9,
    color: '#0369A1',
    letterSpacing: 0.5,
  },
  priorityBadgeGreen: {
    alignSelf: 'flex-start',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginBottom: 2,
  },
  priorityTextGreen: {
    fontFamily: FontFamily.extraBold,
    fontSize: 9,
    color: '#15803D',
    letterSpacing: 0.5,
  },
  priorityBadgeAmber: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginBottom: 2,
  },
  priorityTextAmber: {
    fontFamily: FontFamily.extraBold,
    fontSize: 9,
    color: '#B45309',
    letterSpacing: 0.5,
  },
  adviceTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  adviceBody: {
    fontFamily: FontFamily.regular,
    color: '#334155',
  },

  // ─── Quick Scan Action Banner ─────────────
  quickScanBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  quickScanLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  quickScanIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickScanTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  quickScanSubtitle: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 2,
  },

  // ─── Field History ────────────────────────
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  textLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  textLink: {
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  historyTimeline: {
    gap: 0,
  },
  historyItem: {
    flexDirection: 'row',
  },
  historyDotCol: {
    alignItems: 'center',
    width: 20,
    marginRight: Spacing.md,
  },
  historyDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 6,
  },
  historyLine: {
    width: 2,
    flex: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 4,
  },
  historyContent: {
    flex: 1,
    paddingBottom: Spacing.md,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  photoThumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.sm,
    backgroundColor: '#E2E8F0',
  },
  historyMeta: {
    flex: 1,
  },
  historyStage: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  historyDate: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  confidenceChip: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  confidenceChipText: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    color: '#15803D',
  },
  aiFeatureBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F0FDF4',
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: '#BBF7D0',
    padding: Spacing.md,
    marginBottom: Spacing.lg,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  aiBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  aiBannerIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  aiBadgePill: {
    backgroundColor: '#16A34A',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  aiBadgePillText: {
    fontFamily: FontFamily.bold,
    fontSize: 9.5,
    color: '#FFFFFF',
    textTransform: 'uppercase',
  },
  gpuBadgePill: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  gpuBadgePillText: {
    fontFamily: FontFamily.bold,
    fontSize: 9,
    color: '#4F46E5',
  },
  aiBannerTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  aiBannerSubtitle: {
    fontFamily: FontFamily.regular,
    color: '#475569',
    marginTop: 2,
    lineHeight: 16,
  },
  aiBannerArrowWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  whatIfHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  whatIfHeaderBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 11.5,
    color: '#0284C7',
  },
  cachedStalePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    marginBottom: 8,
  },
  cachedStaleText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11.5,
    color: '#B45309',
  },
  degradedNoticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 10,
    borderRadius: Radius.md,
    marginBottom: 10,
  },
  degradedNoticeText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 11.5,
    color: '#92400E',
    lineHeight: 16,
  },
  windowPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(2, 132, 199, 0.14)',
  },
  windowPillText: {
    fontFamily: FontFamily.bold,
    fontSize: 11.5,
    color: '#0369A1',
  },
  fertInlineSummary: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(22, 163, 74, 0.16)',
    gap: 2,
  },
  fertInlineSummaryText: {
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    fontSize: 11.5,
    color: '#15803D',
  },
  fertInlineCostText: {
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
    fontSize: 11,
    color: '#166534',
  },
  fertPlanBox: {
    marginTop: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    overflow: 'hidden',
  },
  fertPlanHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#DCFCE7',
  },
  fertPlanHeaderTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#15803D',
  },
  fertPlanHeaderSub: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
  },
  fertBagsList: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  fertBagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  fertBagName: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    color: '#0F172A',
  },
  fertBagPerAcre: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  fertBagTotalPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  fertBagTotalText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#15803D',
  },
  fertCostFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  fertCostLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: '#475569',
  },
  fertCostValue: {
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
    color: '#0F172A',
  },
  fertCostPerAcre: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 1,
  },
  traceContainer: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    marginTop: 4,
  },
  traceToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  traceHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  traceIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  traceToggleText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    color: '#0F172A',
  },
  traceToggleSub: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  traceChevronPill: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  traceBody: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
    gap: 8,
  },
  traceMetricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  traceMetricTile: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  traceMetricLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#64748B',
  },
  traceMetricValue: {
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    fontSize: 13,
    color: '#0F172A',
    marginTop: 2,
  },
  traceFusionBox: {
    backgroundColor: '#F0FDF4',
    borderLeftWidth: 3,
    borderLeftColor: '#16A34A',
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  traceFusionNote: {
    fontFamily: FontFamily.medium,
    fontSize: 11.5,
    color: '#1E293B',
    lineHeight: 17,
  },
  traceRuleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  traceRuleCitation: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#475569',
    lineHeight: 16,
  },
  stageSourcePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Radius.md,
    borderWidth: 1,
    marginBottom: 10,
  },
  stageSourcePillEstimate: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  stageSourcePillVerified: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  stageSourceText: {
    flex: 1,
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
  },
  scanPromptCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#FCD34D',
    padding: 12,
    gap: 10,
    marginBottom: 12,
  },
  scanPromptLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  scanPromptIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanPromptTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
    color: '#92400E',
  },
  scanPromptBody: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 17,
    color: '#78350F',
    marginTop: 2,
  },
  scanPromptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    paddingVertical: 10,
    borderRadius: Radius.sm,
  },
  scanPromptBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  inviteQuickBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  inviteQuickBadgeText: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
    color: '#FFFFFF',
  },
  pendingInviteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    borderRadius: Radius.lg,
    padding: 12,
  },
  pendingInviteIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingInviteTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
    color: '#14532D',
  },
  pendingInviteSub: {
    fontFamily: FontFamily.regular,
    fontSize: 11.5,
    color: '#166534',
    marginTop: 1,
  },
  pendingInviteActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  pendingInviteActionText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#15803D',
  },
});
