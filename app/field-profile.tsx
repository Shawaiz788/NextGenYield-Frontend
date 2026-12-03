import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useApp } from '@/context/app-context';
import { Colors, STAGE_CONFIG, FontFamily, Spacing, Radius, CardStyle, PrimaryButtonShadow, MetricNumberStyle } from '@/constants/theme';
import { AccessibilityControls } from '@/components/accessibility-bar';
import { StartCycleModal } from '@/components/start-cycle-modal';
import { useActiveCropCycleQuery, useApplyFertilizerMutation, useCompleteIrrigationMutation } from '@/hooks/use-crop-cycles';
import { useDeleteFieldMutation, confirmFieldDeletion } from '@/hooks/use-fields';
import { BackendReachabilityBanner } from '@/components/backend-reachability-banner';


export default function FieldProfileScreen() {
  const theme = Colors.light;
  const { selectedField, removeField, t, language, fontMultiplier } = useApp();

  const [isStartCycleOpen, setIsStartCycleOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'timeline' | 'fertilizer' | 'irrigation'>('timeline');
  const { data: activeCycle, isLoading: isCycleLoading, isError: isCycleError, error: cycleError, refetch: refetchCycle } = useActiveCropCycleQuery(selectedField?.id);
  const applyFertilizerMutation = useApplyFertilizerMutation(selectedField?.id, activeCycle?.cycle_id);
  const completeIrrigationMutation = useCompleteIrrigationMutation(selectedField?.id, activeCycle?.cycle_id);
  const deleteFieldMutation = useDeleteFieldMutation();

  const handleDeleteField = () => {
    if (!selectedField?.id || deleteFieldMutation.isPending) return;
    confirmFieldDeletion(selectedField.displayName, language === 'ur', async () => {
      try {
        await deleteFieldMutation.mutateAsync(selectedField.id);
        removeField(selectedField.id);
        router.back();
      } catch (err: any) {
        Alert.alert(
          language === 'ur' ? 'حذف کرنے میں خرابی' : 'Delete Failed',
          err?.message || 'Unable to delete field. Please try again.'
        );
      }
    });
  };

  const isCycleActive = Boolean((activeCycle && activeCycle.is_active) || selectedField?.cycleStatus === 'active');
  const currentStage = STAGE_CONFIG[selectedField?.currentStageIndex || 0] || STAGE_CONFIG[0];

  const currentDas = React.useMemo(() => {
    const raw = activeCycle?.sowing_date || selectedField?.sowingDate;
    if (raw && /^\d{4}-\d{2}-\d{2}/.test(raw.trim())) {
      const [y, m, d] = raw.trim().slice(0, 10).split('-').map(Number);
      const sow = new Date(y, m - 1, d);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.max(1, Math.min(140, Math.round((today.getTime() - sow.getTime()) / 86400000) + 1));
    }
    return selectedField?.daysAfterSowing ?? 1;
  }, [activeCycle?.sowing_date, selectedField?.sowingDate, selectedField?.daysAfterSowing]);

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

  const tabs = [
    { key: 'timeline' as const, label: t.tabStages, icon: 'time-outline' as const },
    { key: 'fertilizer' as const, label: t.tabFertilizer, icon: 'nutrition-outline' as const },
    { key: 'irrigation' as const, label: t.tabIrrigation, icon: 'water-outline' as const },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        {/* Absolutely centered title across full screen width */}
        <View pointerEvents="none" style={styles.absoluteCenterTitleGroup}>
          <Text numberOfLines={1} style={[styles.topBarTitle, { fontSize: 16 * fontMultiplier }]}>
            {t.fieldProfile}
          </Text>
          <Text numberOfLines={1} style={styles.topBarSubtitle}>
            {selectedField.code} · {isCycleActive ? selectedField.wheatVariety : t.cycleNotStarted}
          </Text>
        </View>

        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={20} color={Colors.light.text} />
        </TouchableOpacity>

        <View style={styles.topBarRightGroup}>
          <AccessibilityControls />
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>

        {isCycleError && (
          <BackendReachabilityBanner
            isUrdu={false}
            error={cycleError}
            onRetry={() => refetchCycle()}
            style={{ marginHorizontal: 0, marginBottom: 12 }}
          />
        )}
        {/* Field Summary Card */}
        <View style={styles.summaryCard}>
          <View style={[styles.summaryAccent, { backgroundColor: isCycleActive ? currentStage.color : '#D97706' }]} />
          <View style={styles.summaryContent}>
            <View style={styles.summaryTopRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldTitle, { fontSize: 17 * fontMultiplier }]}>{selectedField.displayName}</Text>
                <Text style={styles.fieldLocation}>{selectedField.district} · {selectedField.soilTexture}</Text>
              </View>
              <View style={[styles.stageBadge, { backgroundColor: isCycleActive ? currentStage.lightBg : '#FEF3C7' }]}>
                <Text style={[styles.stageBadgeText, { color: isCycleActive ? currentStage.color : '#D97706' }]}>
                  {isCycleActive ? stageNames[selectedField.currentStageIndex] : t.cycleNotStarted}
                </Text>
              </View>
            </View>

            {/* Stats Grid — Values Emphasized Above Labels (Tabular Metrics) */}
            <View style={styles.gridRow}>
              <View style={[styles.gridItem, { backgroundColor: '#F0FDF4', borderColor: 'rgba(22, 163, 74, 0.14)' }]}>
                <Ionicons name="resize-outline" size={16} color={Colors.light.primary} style={{ marginBottom: 6 }} />
                <Text style={styles.gridVal}>{selectedField.areaAcres} Ac</Text>
                <Text style={styles.gridLabel}>{t.area}</Text>
              </View>
              <View style={[styles.gridItem, { backgroundColor: '#EFF6FF', borderColor: 'rgba(37, 99, 235, 0.14)' }]}>
                <Ionicons name="calendar-outline" size={16} color={Colors.light.irrigation} style={{ marginBottom: 6 }} />
                <Text style={[styles.gridVal, { fontSize: 15 }]}>{isCycleActive ? selectedField.sowingDate : t.cycleNotStarted}</Text>
                <Text style={styles.gridLabel}>{t.sowingDate}</Text>
              </View>
              <View style={[styles.gridItem, { backgroundColor: '#F0FDF4', borderColor: 'rgba(22, 163, 74, 0.14)' }]}>
                <Ionicons name="trophy-outline" size={16} color={Colors.light.primary} style={{ marginBottom: 6 }} />
                <Text style={[styles.gridVal, { color: Colors.light.primary }]}>{isCycleActive ? `${selectedField.yieldMaundsPerAcre} M/Ac` : '--'}</Text>
                <Text style={styles.gridLabel}>{t.harvestReturn}</Text>
              </View>
              <View style={[styles.gridItem, { backgroundColor: '#FFFBEB', borderColor: 'rgba(217, 119, 6, 0.16)' }]}>
                <Ionicons name="analytics-outline" size={16} color="#D97706" style={{ marginBottom: 6 }} />
                <Text style={[styles.gridVal, { color: '#D97706' }]}>{isCycleActive ? `${selectedField.yieldReturnKgSqm} kg/m²` : '--'}</Text>
                <Text style={styles.gridLabel}>{t.efficiency}</Text>
              </View>
            </View>

            {selectedField.isUserField && !!selectedField.id && (
              <TouchableOpacity
                onPress={handleDeleteField}
                disabled={deleteFieldMutation.isPending}
                style={[styles.deleteFieldBtn, deleteFieldMutation.isPending && { opacity: 0.6 }]}
                activeOpacity={0.8}>
                {deleteFieldMutation.isPending ? (
                  <ActivityIndicator size="small" color="#DC2626" style={{ marginRight: 6 }} />
                ) : (
                  <Ionicons name="trash-outline" size={15} color="#DC2626" style={{ marginRight: 6 }} />
                )}
                <Text style={styles.deleteFieldBtnText}>
                  {deleteFieldMutation.isPending
                    ? (language === 'ur' ? 'حذف ہو رہا ہے...' : 'Deleting Field...')
                    : (language === 'ur' ? 'کھیت حذف کریں' : 'Delete Field')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {!isCycleActive && (
          <View style={styles.fallowNoticeCard}>
            <View style={styles.fallowNoticeHeader}>
              <View style={styles.fallowIconCircle}>
                <MaterialCommunityIcons name="seed-outline" size={24} color="#D97706" />
              </View>
              <View style={{ flex: 1, marginLeft: Spacing.md }}>
                <Text style={[styles.fallowNoticeTitle, { fontSize: 15 * fontMultiplier }]}>
                  {t.cycleNotStarted}
                </Text>
                <Text style={[styles.fallowNoticeDesc, { fontSize: 12 * fontMultiplier }]}>
                  {language === 'ur'
                    ? 'اس کھیت میں ابھی فصل کا دورانیہ شروع نہیں ہوا۔ مرحلہ وار رہنمائی، کھاد اور آبپاشی کا شیڈول حاصل کرنے کے لیے دورانیہ شروع کریں۔'
                    : 'Crop cycle has not started for this field yet. Choose seed variant and fertilizer company to start 140-day schedule tracking.'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => setIsStartCycleOpen(true)}
              style={styles.startCycleBtn}
              activeOpacity={0.85}>
              <MaterialCommunityIcons name="sprout" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={[styles.startCycleBtnText, { fontSize: 13.5 * fontMultiplier }]}>
                {t.startCropCycle}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Underline Tab Switcher */}
        <View style={styles.tabContainer}>
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                style={[styles.tabBtn, isActive && styles.tabBtnActive]}
                activeOpacity={0.7}>
                <Ionicons
                  name={tab.icon}
                  size={16}
                  color={isActive ? Colors.light.primary : Colors.light.textMuted}
                  style={{ marginRight: 4 }}
                />
                <Text style={[styles.tabText, isActive && styles.tabTextActive]}>
                  {tab.label}
                </Text>
                {isActive && <View style={styles.tabUnderline} />}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Tab 1: Stage Timeline */}
        {activeTab === 'timeline' && (
          <View style={styles.card}>
            <Text style={[styles.cardHeading, { fontSize: 16 * fontMultiplier }]}>{t.growthMilestones}</Text>
            <Text style={styles.cardSub}>
              {isCycleActive ? t.sixBiologicalStages : (language === 'ur' ? 'دورانیہ شروع ہونے پر تمام مراحل فعال ہوں گے' : 'Stages will activate once cycle is started')}
            </Text>

            <View style={styles.timelineList}>
              {STAGE_CONFIG.map((stage, idx) => {
                const isPassed = isCycleActive && idx < selectedField.currentStageIndex;
                const isCurrent = isCycleActive && idx === selectedField.currentStageIndex;

                return (
                  <View key={stage.key} style={styles.timelineItem}>
                    <View style={styles.dotColumn}>
                      <View
                        style={[
                          styles.dot,
                          isCurrent && { backgroundColor: stage.color, borderColor: '#FFFFFF', borderWidth: 2.5, width: 22, height: 22, borderRadius: 11 },
                          isPassed && { backgroundColor: theme.primary },
                          !isPassed && !isCurrent && { backgroundColor: '#CBD5E1' },
                        ]}>
                        {isPassed && <Ionicons name="checkmark" size={10} color="#FFFFFF" />}
                      </View>
                      {idx < STAGE_CONFIG.length - 1 && (
                        <View style={[styles.stemLine, isPassed && { backgroundColor: theme.primary }]} />
                      )}
                    </View>

                    <View style={styles.stageContent}>
                      <View style={styles.stageTitleRow}>
                        <Text style={[styles.stageName, { fontSize: 14 * fontMultiplier }]}>
                          {stageNames[idx]}
                        </Text>
                        <View
                          style={[
                            styles.statusTag,
                            isCurrent && { backgroundColor: stage.lightBg },
                            isPassed && { backgroundColor: Colors.light.primaryLight },
                            !isPassed && !isCurrent && { backgroundColor: '#F1F5F9' },
                          ]}>
                          <Text
                            style={[
                              styles.statusTagText,
                              isCurrent && { color: stage.color },
                              isPassed && { color: Colors.light.primaryDark },
                              !isPassed && !isCurrent && { color: Colors.light.textSecondary },
                            ]}>
                            {!isCycleActive
                              ? (language === 'ur' ? 'منتظر' : 'Pending')
                              : isCurrent
                                ? t.activeNow
                                : isPassed
                                  ? t.completed
                                  : t.upcoming}
                          </Text>
                        </View>
                      </View>
                      <Text style={[styles.stageSummary, { fontSize: 12 * fontMultiplier, lineHeight: 18 * fontMultiplier }]}>
                        {stageDescs[idx]}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Tab 2: Fertilizer Schedule (with Peak-End Progress Affirmation) */}
        {activeTab === 'fertilizer' && (
          <View style={styles.card}>
            {(() => {
              const list = activeCycle?.fertilizer_schedules || [];
              const doneCount = list.length > 0
                ? list.filter((e) => e.is_applied).length
                : selectedField.fertilizerPlan.filter((e) => e.applied).length;
              const totalCount = list.length > 0 ? list.length : selectedField.fertilizerPlan.length;
              const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
              return (
                <>
                  <View style={styles.progressHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardHeading, { fontSize: 16 * fontMultiplier }]}>{t.fertilizerApplications}</Text>
                      <Text style={[styles.cardSub, { marginBottom: 0 }]}>{t.dosesPerAcre}</Text>
                    </View>
                    <View style={styles.progressCountPill}>
                      <Ionicons name={pct === 100 ? 'sparkles' : 'checkmark-done'} size={13} color="#15803D" />
                      <Text style={styles.progressCountText}>{doneCount}/{totalCount}</Text>
                    </View>
                  </View>
                  {totalCount > 0 && (
                    <View style={styles.scheduleBarTrack}>
                      <View style={[styles.scheduleBarFill, { width: `${pct}%` }]} />
                    </View>
                  )}
                </>
              );
            })()}

            <View style={styles.ledgerList}>
              {activeCycle?.fertilizer_schedules && activeCycle.fertilizer_schedules.length > 0 ? (
                activeCycle.fertilizer_schedules.map((entry, idx) => {
                  const fertId = entry.fertilizer_id ?? entry.schedule_id ?? `fert-${idx}`;
                  const isRowPending = applyFertilizerMutation.isPending && applyFertilizerMutation.variables === fertId;
                  const isUpcoming = !entry.is_applied && currentDas < entry.target_das;
                  return (
                    <View key={String(fertId)} style={[styles.ledgerRow, entry.is_applied && styles.ledgerRowApplied]}>
                      <View style={styles.ledgerHeader}>
                        <Text style={[styles.ledgerStage, { fontSize: 13.5 * fontMultiplier }]}>
                          {entry.stage_name || (language === 'ur' ? `قسط ${entry.split_number ?? idx + 1}` : `Split ${entry.split_number ?? idx + 1}`)}
                        </Text>
                        <TouchableOpacity
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          onPress={() => applyFertilizerMutation.mutate(fertId)}
                          disabled={entry.is_applied || isUpcoming || applyFertilizerMutation.isPending}
                          style={[
                            styles.appliedPill,
                            entry.is_applied
                              ? styles.appliedPillDone
                              : isUpcoming
                                ? styles.appliedPillLocked
                                : styles.appliedPillScheduled,
                          ]}
                          activeOpacity={0.8}>
                          {isRowPending ? (
                            <ActivityIndicator size="small" color="#B45309" style={{ marginRight: 5 }} />
                          ) : (
                            <Ionicons
                              name={
                                entry.is_applied
                                  ? 'checkmark-circle'
                                  : isUpcoming
                                    ? 'lock-closed-outline'
                                    : 'ellipse-outline'
                              }
                              size={14}
                              color={
                                entry.is_applied
                                  ? Colors.light.primaryDark
                                  : isUpcoming
                                    ? '#94A3B8'
                                    : '#B45309'
                              }
                              style={{ marginRight: 4 }}
                            />
                          )}
                          <Text
                            style={[
                              styles.appliedPillText,
                              entry.is_applied
                                ? styles.appliedPillTextDone
                                : isUpcoming
                                  ? styles.appliedPillTextLocked
                                  : styles.appliedPillTextScheduled,
                            ]}>
                            {isRowPending
                              ? (language === 'ur' ? 'محفوظ ہو رہا ہے...' : 'Saving...')
                              : entry.is_applied
                                ? t.applied
                                : isUpcoming
                                  ? (language === 'ur' ? `دن ${entry.target_das} کو` : `Due Day ${entry.target_das}`)
                                  : (language === 'ur' ? 'مکمل کریں' : 'Mark Applied')}
                          </Text>
                        </TouchableOpacity>
                      </View>
                      <Text style={[styles.ledgerType, { fontSize: 13 * fontMultiplier }]}>{entry.nutrient_type}</Text>
                      <Text style={styles.ledgerDose}>Dose: {entry.dose_per_acre}</Text>
                      <Text style={styles.ledgerDate}>📅 Target DAS: Day {entry.target_das}</Text>
                    </View>
                  );
                })
              ) : (
                selectedField.fertilizerPlan.map((entry, idx) => (
                  <View key={idx} style={[styles.ledgerRow, entry.applied && styles.ledgerRowApplied]}>
                    <View style={styles.ledgerHeader}>
                      <Text style={[styles.ledgerStage, { fontSize: 13 * fontMultiplier }]}>{entry.stage}</Text>
                      <View style={[styles.appliedPill, entry.applied ? styles.appliedPillDone : styles.appliedPillScheduled]}>
                        <Text style={[styles.appliedPillText, entry.applied ? styles.appliedPillTextDone : styles.appliedPillTextScheduled]}>
                          {entry.applied ? t.applied : t.scheduled}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.ledgerType, { fontSize: 13 * fontMultiplier }]}>{entry.type}</Text>
                    <Text style={styles.ledgerDose}>Dose: {entry.dosePerAcre}</Text>
                    <Text style={styles.ledgerDate}>📅 {entry.date}</Text>
                  </View>
                ))
              )}
            </View>
          </View>
        )}

        {/* Tab 3: Irrigation Log (with Peak-End Progress Affirmation) */}
        {activeTab === 'irrigation' && (
          <View style={styles.card}>
            {(() => {
              const list = activeCycle?.irrigation_schedules || [];
              const doneCount = list.length > 0
                ? list.filter((e) => e.is_completed).length
                : selectedField.irrigationPlan.filter((e) => e.completed).length;
              const totalCount = list.length > 0 ? list.length : selectedField.irrigationPlan.length;
              const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
              return (
                <>
                  <View style={styles.progressHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cardHeading, { fontSize: 16 * fontMultiplier }]}>{t.irrigationSchedule}</Text>
                      <Text style={[styles.cardSub, { marginBottom: 0 }]}>{t.waterTimingMatched}</Text>
                    </View>
                    <View style={[styles.progressCountPill, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                      <Ionicons name={pct === 100 ? 'sparkles' : 'water'} size={13} color="#2563EB" />
                      <Text style={[styles.progressCountText, { color: '#1D4ED8' }]}>{doneCount}/{totalCount}</Text>
                    </View>
                  </View>
                  {totalCount > 0 && (
                    <View style={styles.scheduleBarTrack}>
                      <View style={[styles.scheduleBarFill, { width: `${pct}%`, backgroundColor: '#2563EB' }]} />
                    </View>
                  )}
                </>
              );
            })()}

            <View style={styles.ledgerList}>
              {activeCycle?.irrigation_schedules && activeCycle.irrigation_schedules.length > 0 ? (
                activeCycle.irrigation_schedules.map((irrig, idx) => {
                  const irrigId = irrig.irrigation_id ?? irrig.schedule_id ?? `irrig-${idx}`;
                  const metaLine = [
                    irrig.stage_name,
                    irrig.water_source ? `${t.source}: ${irrig.water_source}` : null,
                    irrig.water_depth_inches ? `${irrig.water_depth_inches}" Depth` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <View key={String(irrigId)} style={[styles.ledgerRow, irrig.is_completed && styles.ledgerRowApplied]}>
                      <Text style={[styles.ledgerStage, { fontSize: 13.5 * fontMultiplier, lineHeight: 19 * fontMultiplier }]}>
                        {irrig.event_name}
                      </Text>
                      {metaLine ? (
                        <Text style={[styles.ledgerType, { fontSize: 12.5 * fontMultiplier }]}>{metaLine}</Text>
                      ) : null}
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 8 }}>
                        <Text style={[styles.ledgerDate, { flex: 1 }]}>📅 Target DAS: Day {irrig.target_das}</Text>
                        <TouchableOpacity
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          onPress={() => completeIrrigationMutation.mutate(irrigId)}
                          disabled={irrig.is_completed || currentDas < irrig.target_das || completeIrrigationMutation.isPending}
                          style={[
                            styles.appliedPill,
                            irrig.is_completed
                              ? styles.appliedPillDone
                              : currentDas < irrig.target_das
                                ? styles.appliedPillLocked
                                : styles.appliedPillScheduled,
                          ]}
                          activeOpacity={0.8}>
                          {completeIrrigationMutation.isPending && completeIrrigationMutation.variables === irrigId ? (
                            <ActivityIndicator size="small" color="#B45309" style={{ marginRight: 5 }} />
                          ) : (
                            <Ionicons
                              name={
                                irrig.is_completed
                                  ? 'checkmark-circle'
                                  : currentDas < irrig.target_das
                                    ? 'lock-closed-outline'
                                    : 'ellipse-outline'
                              }
                              size={14}
                              color={
                                irrig.is_completed
                                  ? Colors.light.primaryDark
                                  : currentDas < irrig.target_das
                                    ? '#94A3B8'
                                    : '#B45309'
                              }
                              style={{ marginRight: 4 }}
                            />
                          )}
                          <Text
                            style={[
                              styles.appliedPillText,
                              irrig.is_completed
                                ? styles.appliedPillTextDone
                                : currentDas < irrig.target_das
                                  ? styles.appliedPillTextLocked
                                  : styles.appliedPillTextScheduled,
                            ]}>
                            {completeIrrigationMutation.isPending && completeIrrigationMutation.variables === irrigId
                              ? (language === 'ur' ? 'محفوظ ہو رہا ہے...' : 'Saving...')
                              : irrig.is_completed
                                ? t.completed
                                : currentDas < irrig.target_das
                                  ? (language === 'ur' ? `دن ${irrig.target_das} کو` : `Due Day ${irrig.target_das}`)
                                  : (language === 'ur' ? 'مکمل کریں' : 'Mark Done')}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              ) : (
                selectedField.irrigationPlan.map((irrig, idx) => (
                  <View key={idx} style={[styles.ledgerRow, irrig.completed && styles.ledgerRowApplied]}>
                    <Text style={[styles.ledgerStage, { fontSize: 13.5 * fontMultiplier, lineHeight: 19 * fontMultiplier }]}>
                      {irrig.event}
                    </Text>
                    <Text style={[styles.ledgerType, { fontSize: 12.5 * fontMultiplier }]}>{t.source}: {irrig.source}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 8 }}>
                      <Text style={[styles.ledgerDate, { flex: 1 }]}>{t.date}: {irrig.date}</Text>
                      <View style={[styles.appliedPill, irrig.completed ? styles.appliedPillDone : styles.appliedPillScheduled]}>
                        <Text style={[styles.appliedPillText, irrig.completed ? styles.appliedPillTextDone : styles.appliedPillTextScheduled]}>
                          {irrig.completed ? t.completed : t.upcoming}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </View>
          </View>
        )}

        <View style={{ height: Spacing.xxxl }} />
      </ScrollView>

      {/* Start Cycle Modal */}
      <StartCycleModal
        visible={isStartCycleOpen}
        field={selectedField}
        onClose={() => setIsStartCycleOpen(false)}
        onSuccess={() => {
          setIsStartCycleOpen(false);
          refetchCycle();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  topBar: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderLight,
  },
  absoluteCenterTitleGroup: {
    position: 'absolute',
    left: 80,
    right: 80,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 0,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    zIndex: 1,
  },
  topBarRightGroup: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    zIndex: 1,
  },
  topBarTitle: {
    fontFamily: FontFamily.extraBold,
    color: Colors.light.text,
    textAlign: 'center',
  },
  topBarSubtitle: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.light.textSecondary,
    marginTop: 1,
    textAlign: 'center',
  },
  scroll: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: 14,
  },

  // ─── Fallow Notice Card ───────────────────
  fallowNoticeCard: {
    ...CardStyle,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    padding: 16,
  },
  fallowNoticeHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  fallowIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallowNoticeTitle: {
    fontFamily: FontFamily.bold,
    color: '#92400E',
    marginBottom: 4,
  },
  fallowNoticeDesc: {
    fontFamily: FontFamily.regular,
    color: '#78350F',
    lineHeight: 18,
  },
  startCycleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.primary,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: Radius.md,
    marginTop: 2,
  },
  startCycleBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },

  // ─── Summary Card ─────────────────────────
  summaryCard: {
    ...CardStyle,
    overflow: 'hidden',
    padding: 0,
  },
  summaryAccent: {
    height: 4,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
  },
  summaryContent: {
    padding: 18,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  fieldTitle: {
    fontFamily: FontFamily.extraBold,
    color: Colors.light.text,
  },
  fieldLocation: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  stageBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
  },
  stageBadgeText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
  },
  gridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  gridItem: {
    width: '48%',
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: 'flex-start',
  },
  gridLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: Colors.light.textCaption,
    marginTop: 2,
  },
  gridVal: {
    ...MetricNumberStyle,
    fontSize: 17,
    color: Colors.light.text,
  },

  // ─── Underline Tabs ───────────────────────
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tabBtnActive: {},
  tabText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: Colors.light.textMuted,
  },
  tabTextActive: {
    color: Colors.light.primary,
    fontFamily: FontFamily.bold,
  },
  tabUnderline: {
    position: 'absolute',
    bottom: 0,
    left: '15%',
    right: '15%',
    height: 3,
    backgroundColor: Colors.light.primary,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },

  // ─── Content Card ─────────────────────────
  card: {
    ...CardStyle,
    padding: Spacing.xl,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  progressCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  progressCountText: {
    ...MetricNumberStyle,
    fontSize: 12,
    color: '#15803D',
  },
  scheduleBarTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F1F5F9',
    marginBottom: Spacing.lg,
    overflow: 'hidden',
  },
  scheduleBarFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#16A34A',
  },
  cardHeading: {
    fontFamily: FontFamily.bold,
    color: Colors.light.text,
  },
  cardSub: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.light.textSecondary,
    marginTop: 2,
    marginBottom: Spacing.lg,
  },
  timelineList: {
    gap: 0,
  },
  timelineItem: {
    flexDirection: 'row',
  },
  dotColumn: {
    alignItems: 'center',
    width: 28,
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stemLine: {
    width: 3,
    flex: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 4,
    borderRadius: 2,
  },
  stageContent: {
    flex: 1,
    marginLeft: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  stageTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 3,
  },
  stageName: {
    fontFamily: FontFamily.bold,
    color: Colors.light.text,
  },
  statusTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusTagText: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
  },
  stageSummary: {
    fontFamily: FontFamily.regular,
    color: Colors.light.textSecondary,
  },

  // ─── Ledger ───────────────────────────────
  ledgerList: {
    gap: 10,
  },
  ledgerRow: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  ledgerRowApplied: {
    backgroundColor: '#FFFFFF',
    borderColor: Colors.light.primaryLight,
  },
  ledgerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  ledgerStage: {
    fontFamily: FontFamily.bold,
    color: Colors.light.text,
  },
  appliedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  appliedPillDone: {
    backgroundColor: Colors.light.primaryLight,
  },
  appliedPillScheduled: {
    backgroundColor: '#FEF3C7',
  },
  appliedPillLocked: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  appliedPillTextLocked: {
    color: '#94A3B8',
  },
  appliedPillText: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
  },
  appliedPillTextDone: {
    color: Colors.light.primaryDark,
  },
  appliedPillTextScheduled: {
    color: '#B45309',
  },
  ledgerType: {
    fontFamily: FontFamily.semiBold,
    color: Colors.light.primaryDark,
    marginBottom: 2,
  },
  ledgerDose: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#475569',
  },
  ledgerDate: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  deleteFieldBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: Radius.md,
    paddingVertical: 10,
  },
  deleteFieldBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    color: '#DC2626',
  },
});
