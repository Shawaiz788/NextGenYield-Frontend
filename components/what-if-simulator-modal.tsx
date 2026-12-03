import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Colors,
  FontFamily,
  Spacing,
  Radius,
  CardStyle,
  PrimaryButtonShadow,
  MetricNumberStyle,
} from '@/constants/theme';
import { useApp } from '@/context/app-context';
import { useEvaluateDecisionMutation } from '@/hooks/use-advisory';
import { AgronomicDecisionDTO, DecisionEvaluatePayloadDTO } from '@/services/api-client';
import { BackendReachabilityBanner } from '@/components/backend-reachability-banner';

interface WhatIfSimulatorModalProps {
  visible: boolean;
  onClose: () => void;
  initialField?: {
    wheatVariety?: string;
    soilTexture?: string;
    areaAcres?: number;
    currentStageIndex?: number;
    fertilizerCompany?: string;
  };
}

const STAGES = [
  { idx: 0, en: 'Tillering', ur: 'شاخیں', das: 23 },
  { idx: 1, en: 'Jointing', ur: 'گولی', das: 50 },
  { idx: 2, en: 'Booting', ur: 'گوبھ', das: 75 },
  { idx: 3, en: 'Flowering', ur: 'بور', das: 95 },
  { idx: 4, en: 'Grain Fill', ur: 'دانہ', das: 116 },
  { idx: 5, en: 'Maturity', ur: 'پکائی', das: 138 },
];

const SOIL_TEXTURES = ['Sandy Loam', 'Loam', 'Clay Loam', 'Clay'];
const FERTILITIES = [
  { key: 'poor', en: 'Poor', ur: 'کمزور' },
  { key: 'medium', en: 'Medium', ur: 'درمیانی' },
  { key: 'fertile', en: 'Fertile', ur: 'زرخیز' },
];
const VARIETIES = ['Akbar-2019', 'Dilkash-2020', 'Subhani-2021', 'Fakhar-e-Bhakkar'];
const FERT_TYPES = [
  { key: 'dap_urea', en: 'DAP + Urea', ur: 'ڈی اے پی + یوریا' },
  { key: 'nitrophos_can', en: 'Nitrophos + CAN', ur: 'نائٹروفاس + کین' },
  { key: 'ssp_urea', en: 'SSP + Urea', ur: 'ایس ایس پی + یوریا' },
  { key: 'organic_urea', en: 'Organic + Urea', ur: 'دیسی + یوریا' },
];
const BRANDS = ['FFC', 'Engro', 'Fatima'];
const SOWING_METHODS = [
  { key: 'Drill Sowing', en: 'Drill', ur: 'ڈرل' },
  { key: 'Raised Bed Planter', en: 'Raised Bed', ur: 'بیڈ پلانٹر' },
  { key: 'Broadcasting', en: 'Broadcast', ur: 'چھٹہ' },
];

const PRESETS = [
  {
    id: 'wind_heat_conflict',
    labelEn: 'Windy Heat Storm (Anthesis)',
    labelUr: 'بور پر جھکڑ اور گرمی',
    icon: 'thunderstorm-outline' as const,
    color: '#DC2626',
    state: {
      stageIndex: 3, das: 95, soilTexture: 'Clay Loam', soilFertility: 'medium',
      isSaline: false, variety: 'Akbar-2019', fertType: 'dap_urea', brand: 'FFC',
      sowing: 'Drill Sowing', tempC: 35, rhPct: 26, windKmh: 18, gustKmh: 27,
      rain48Mm: 0, wetHours: 0, aphids: 0, simulateOffline: false,
    },
  },
  {
    id: 'rain_leaching',
    labelEn: 'Heavy Rain Before Urea',
    labelUr: 'یوریا سے قبل تیز بارش',
    icon: 'rainy-outline' as const,
    color: '#0284C7',
    state: {
      stageIndex: 0, das: 22, soilTexture: 'Sandy Loam', soilFertility: 'poor',
      isSaline: true, variety: 'Fakhar-e-Bhakkar', fertType: 'nitrophos_can', brand: 'Fatima',
      sowing: 'Raised Bed Planter', tempC: 19, rhPct: 72, windKmh: 9, gustKmh: 12,
      rain48Mm: 22, wetHours: 2, aphids: 0, simulateOffline: false,
    },
  },
  {
    id: 'rust_epidemic',
    labelEn: 'Cool Humid Rust Alert',
    labelUr: 'زرد کنگی کا شدید خطرہ',
    icon: 'warning-outline' as const,
    color: '#D97706',
    state: {
      stageIndex: 2, das: 76, soilTexture: 'Clay Loam', soilFertility: 'medium',
      isSaline: false, variety: 'Dilkash-2020', fertType: 'dap_urea', brand: 'Engro',
      sowing: 'Drill Sowing', tempC: 15, rhPct: 93, windKmh: 7, gustKmh: 10,
      rain48Mm: 2, wetHours: 10, aphids: 0, simulateOffline: false,
    },
  },
  {
    id: 'weather_outage',
    labelEn: 'Offline Weather Outage',
    labelUr: 'آف لائن موسم (بنیادی اصول)',
    icon: 'cloud-offline-outline' as const,
    color: '#64748B',
    state: {
      stageIndex: 0, das: 23, soilTexture: 'Loam', soilFertility: 'medium',
      isSaline: false, variety: 'Akbar-2019', fertType: 'dap_urea', brand: 'FFC',
      sowing: 'Drill Sowing', tempC: 20, rhPct: 55, windKmh: 7, gustKmh: 9,
      rain48Mm: 0, wetHours: 0, aphids: 0, simulateOffline: true,
    },
  },
];

export function WhatIfSimulatorModal({ visible, onClose, initialField }: WhatIfSimulatorModalProps) {
  const { language, fontMultiplier } = useApp();
  const isUrdu = language === 'ur';
  const evaluateMutation = useEvaluateDecisionMutation();

  const [stageIndex, setStageIndex] = useState(initialField?.currentStageIndex ?? 2);
  const [das, setDas] = useState(STAGES[initialField?.currentStageIndex ?? 2]?.das ?? 75);
  const [soilTexture, setSoilTexture] = useState(initialField?.soilTexture || 'Clay Loam');
  const [soilFertility, setSoilFertility] = useState('medium');
  const [isSaline, setIsSaline] = useState(false);
  const [variety, setVariety] = useState(initialField?.wheatVariety || 'Akbar-2019');
  const [fertType, setFertType] = useState('dap_urea');
  const [brand, setBrand] = useState('FFC');
  const [sowing, setSowing] = useState('Drill Sowing');
  const [areaAcres] = useState(initialField?.areaAcres || 5.0);

  // Weather & scouting controls
  const [tempC, setTempC] = useState(22);
  const [rhPct, setRhPct] = useState(60);
  const [windKmh, setWindKmh] = useState(8);
  const [gustKmh, setGustKmh] = useState(11);
  const [rain48Mm, setRain48Mm] = useState(0);
  const [wetHours, setWetHours] = useState(2);
  const [aphids, setAphids] = useState(0);
  const [simulateOffline, setSimulateOffline] = useState(false);

  const [result, setResult] = useState<AgronomicDecisionDTO | null>(null);

  const runEvaluation = async (overridePayload?: DecisionEvaluatePayloadDTO) => {
    const payload: DecisionEvaluatePayloadDTO = overridePayload || {
      stage_index: stageIndex,
      das,
      wheat_variety: variety,
      soil_texture: soilTexture,
      soil_fertility: soilFertility,
      is_saline: isSaline,
      fertilizer_type: fertType,
      fertilizer_company: brand,
      sowing_method: sowing,
      area_acres: areaAcres,
      observed_aphids_per_tiller: aphids > 0 ? aphids : undefined,
      weather_override: simulateOffline
        ? { simulate_weather_unavailable: true }
        : {
            temperature_c: tempC,
            temp_max_c: tempC + 3,
            temp_min_c: Math.max(2, tempC - 7),
            humidity_pct: rhPct,
            wind_speed_kmh: windKmh,
            wind_gust_kmh: Math.max(windKmh, gustKmh),
            rain_48h_mm: rain48Mm,
            rain_72h_mm: rain48Mm,
            rust_wet_hours_48h: wetHours,
          },
    };
    try {
      const res = await evaluateMutation.mutateAsync(payload);
      setResult(res);
    } catch {
      // Handled by evaluateMutation.isError banner
    }
  };

  useEffect(() => {
    if (visible && !result && !evaluateMutation.isPending) {
      runEvaluation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    const s = preset.state;
    setStageIndex(s.stageIndex);
    setDas(s.das);
    setSoilTexture(s.soilTexture);
    setSoilFertility(s.soilFertility);
    setIsSaline(s.isSaline);
    setVariety(s.variety);
    setFertType(s.fertType);
    setBrand(s.brand);
    setSowing(s.sowing);
    setTempC(s.tempC);
    setRhPct(s.rhPct);
    setWindKmh(s.windKmh);
    setGustKmh(s.gustKmh);
    setRain48Mm(s.rain48Mm);
    setWetHours(s.wetHours);
    setAphids(s.aphids);
    setSimulateOffline(s.simulateOffline);

    runEvaluation({
      stage_index: s.stageIndex,
      das: s.das,
      wheat_variety: s.variety,
      soil_texture: s.soilTexture,
      soil_fertility: s.soilFertility,
      is_saline: s.isSaline,
      fertilizer_type: s.fertType,
      fertilizer_company: s.brand,
      sowing_method: s.sowing,
      area_acres: areaAcres,
      observed_aphids_per_tiller: s.aphids > 0 ? s.aphids : undefined,
      weather_override: s.simulateOffline
        ? { simulate_weather_unavailable: true }
        : {
            temperature_c: s.tempC,
            temp_max_c: s.tempC + 3,
            temp_min_c: Math.max(2, s.tempC - 7),
            humidity_pct: s.rhPct,
            wind_speed_kmh: s.windKmh,
            wind_gust_kmh: Math.max(s.windKmh, s.gustKmh),
            rain_48h_mm: s.rain48Mm,
            rain_72h_mm: s.rain48Mm,
            rust_wet_hours_48h: s.wetHours,
          },
    });
  };

  if (!visible) return null;

  const severityColor = (sev: string) => {
    if (sev === 'critical') return '#DC2626';
    if (sev === 'high') return '#D97706';
    if (sev === 'normal') return '#0284C7';
    return '#16A34A';
  };

  const renderStepper = (
    label: string,
    value: number,
    unit: string,
    step: number,
    min: number,
    max: number,
    onChange: (n: number) => void
  ) => (
    <View style={styles.stepperBox}>
      <Text style={styles.stepperLabel} numberOfLines={1}>{label}</Text>
      <View style={styles.stepperControls}>
        <TouchableOpacity
          style={styles.stepperBtn}
          onPress={() => onChange(Math.max(min, value - step))}
          activeOpacity={0.7}>
          <Ionicons name="remove" size={16} color="#0F172A" />
        </TouchableOpacity>
        <Text style={styles.stepperVal}>{value}{unit}</Text>
        <TouchableOpacity
          style={styles.stepperBtn}
          onPress={() => onChange(Math.min(max, value + step))}
          activeOpacity={0.7}>
          <Ionicons name="add" size={16} color="#0F172A" />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent={false} statusBarTranslucent onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={22} color="#0F172A" />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={[styles.headerTitle, { fontSize: 16 * fontMultiplier }]}>
              {isUrdu ? 'زرعی منظرنامہ سمیولیٹر (What-If)' : 'Agronomic What-If Simulator'}
            </Text>
            <Text style={styles.headerSub}>
              {isUrdu
                ? 'موسم، زمین اور کھاد بدل کر اصولی مشورہ جانچیں'
                : 'Test deterministic rules across weather, soil & fertilizer scenarios'}
            </Text>
          </View>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* 1-Tap Presets */}
          <Text style={styles.sectionOverline}>
            {isUrdu ? 'فوری آزمائشی منظرنامے' : '1-TAP STRESS SCENARIOS'}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetsRow}>
            {PRESETS.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={[styles.presetChip, { borderColor: `${p.color}40`, backgroundColor: `${p.color}0D` }]}
                activeOpacity={0.8}
                onPress={() => applyPreset(p)}>
                <Ionicons name={p.icon} size={15} color={p.color} />
                <Text style={[styles.presetChipText, { color: p.color }]}>
                  {isUrdu ? p.labelUr : p.labelEn}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Parameters Card */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              {isUrdu ? '1. فصل، زمین اور کھاد کے عوامل' : '1. Crop, Soil & Fertilizer Factors'}
            </Text>

            <Text style={styles.fieldLabel}>{isUrdu ? 'مرحلہ نمو' : 'Growth Stage'}</Text>
            <View style={styles.chipsWrap}>
              {STAGES.map((st) => {
                const active = stageIndex === st.idx;
                return (
                  <TouchableOpacity
                    key={st.idx}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setStageIndex(st.idx);
                      setDas(st.das);
                    }}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {st.idx + 1}. {isUrdu ? st.ur : st.en}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>{isUrdu ? 'زمین کی قسم (Soil Texture)' : 'Soil Texture'}</Text>
            <View style={styles.chipsWrap}>
              {SOIL_TEXTURES.map((st) => (
                <TouchableOpacity
                  key={st}
                  style={[styles.chip, soilTexture === st && styles.chipActive]}
                  onPress={() => setSoilTexture(st)}>
                  <Text style={[styles.chipText, soilTexture === st && styles.chipTextActive]}>{st}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.inlineRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{isUrdu ? 'زرخیزی' : 'Soil Fertility'}</Text>
                <View style={styles.chipsWrap}>
                  {FERTILITIES.map((f) => (
                    <TouchableOpacity
                      key={f.key}
                      style={[styles.chip, soilFertility === f.key && styles.chipActive]}
                      onPress={() => setSoilFertility(f.key)}>
                      <Text style={[styles.chipText, soilFertility === f.key && styles.chipTextActive]}>
                        {isUrdu ? f.ur : f.en}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>
                  {isUrdu ? 'کلراٹھی / کھاری زمین (Saline/Alkaline)' : 'Saline / Alkaline Soil Flag'}
                </Text>
                <Text style={styles.switchSub}>
                  {isUrdu ? 'زنک سلفیٹ اور +15% لیچنگ مشورہ شامل کرتا ہے' : 'Orthogonal to texture; activates Zinc & +15% leaching'}
                </Text>
              </View>
              <Switch
                value={isSaline}
                onValueChange={setIsSaline}
                trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                thumbColor={isSaline ? '#16A34A' : '#F8FAFC'}
              />
            </View>

            <Text style={styles.fieldLabel}>{isUrdu ? 'گندم کی قسم' : 'Wheat Variety'}</Text>
            <View style={styles.chipsWrap}>
              {VARIETIES.map((v) => (
                <TouchableOpacity
                  key={v}
                  style={[styles.chip, variety === v && styles.chipActive]}
                  onPress={() => setVariety(v)}>
                  <Text style={[styles.chipText, variety === v && styles.chipTextActive]}>{v}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.fieldLabel}>{isUrdu ? 'کھاد کی قسم اور کمپنی' : 'Fertilizer Chemistry & Brand'}</Text>
            <View style={styles.chipsWrap}>
              {FERT_TYPES.map((ft) => (
                <TouchableOpacity
                  key={ft.key}
                  style={[styles.chip, fertType === ft.key && styles.chipActive]}
                  onPress={() => setFertType(ft.key)}>
                  <Text style={[styles.chipText, fertType === ft.key && styles.chipTextActive]}>
                    {isUrdu ? ft.ur : ft.en}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={[styles.chipsWrap, { marginTop: 6 }]}>
              {BRANDS.map((b) => (
                <TouchableOpacity
                  key={b}
                  style={[styles.chip, brand === b && styles.chipActiveBlue]}
                  onPress={() => setBrand(b)}>
                  <Text style={[styles.chipText, brand === b && styles.chipTextActive]}>{b}</Text>
                </TouchableOpacity>
              ))}
              {SOWING_METHODS.map((sm) => (
                <TouchableOpacity
                  key={sm.key}
                  style={[styles.chip, sowing === sm.key && styles.chipActiveAmber]}
                  onPress={() => setSowing(sm.key)}>
                  <Text style={[styles.chipText, sowing === sm.key && styles.chipTextActive]}>
                    {isUrdu ? sm.ur : sm.en}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Weather Controls Card */}
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <Text style={styles.cardTitle}>
                {isUrdu ? '2. موسم اور کھیت کے حالات' : '2. Weather & Scouting Conditions'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontFamily: FontFamily.semiBold, color: '#64748B' }}>
                  {isUrdu ? 'موسم آف لائن' : 'No Weather'}
                </Text>
                <Switch
                  value={simulateOffline}
                  onValueChange={setSimulateOffline}
                  trackColor={{ false: '#CBD5E1', true: '#FCA5A5' }}
                  thumbColor={simulateOffline ? '#DC2626' : '#F8FAFC'}
                />
              </View>
            </View>

            {!simulateOffline && (
              <View style={styles.steppersGrid}>
                {renderStepper(isUrdu ? 'درجہ حرارت' : 'Temp', tempC, '°C', 2, 6, 44, setTempC)}
                {renderStepper(isUrdu ? 'نمی (RH)' : 'Humidity', rhPct, '%', 5, 15, 98, setRhPct)}
                {renderStepper(isUrdu ? 'ہوا' : 'Wind', windKmh, ' km/h', 2, 0, 40, setWindKmh)}
                {renderStepper(isUrdu ? 'جھکڑ (Gust)' : 'Wind Gust', gustKmh, ' km/h', 3, 2, 50, setGustKmh)}
                {renderStepper(isUrdu ? 'بارش (48h)' : 'Rain 48h', rain48Mm, ' mm', 4, 0, 80, setRain48Mm)}
                {renderStepper(isUrdu ? 'سست تیلا/شاخ' : 'Aphids/Tiller', aphids, '', 5, 0, 60, setAphids)}
              </View>
            )}
          </View>

          {evaluateMutation.isError && (
            <BackendReachabilityBanner
              isUrdu={isUrdu}
              error={evaluateMutation.error}
              onRetry={() => runEvaluation()}
              style={{ marginHorizontal: 0 }}
            />
          )}

          {/* Simulated Output Results */}
          {result && (
            <View style={styles.resultsCard}>
              <View style={styles.resultsHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.resultsOverline}>
                    {result.ruleset_version} · {result.weather_source.toUpperCase()}
                  </Text>
                  <Text style={styles.resultsHeading}>
                    {isUrdu ? 'سمیولیشن کا فیصلہ' : 'Deterministic Engine Output'}
                  </Text>
                </View>
                <View style={styles.hashPill}>
                  <Text style={styles.hashPillText}>#{result.output_hash.slice(0, 7)}</Text>
                </View>
              </View>

              {result.degraded_notice_en && (
                <View style={styles.degradedBox}>
                  <Ionicons name="cloud-offline-outline" size={16} color="#B45309" />
                  <Text style={styles.degradedText}>
                    {isUrdu ? result.degraded_notice_ur : result.degraded_notice_en}
                  </Text>
                </View>
              )}

              {/* 4 Domain Decisions */}
              {[result.irrigation, result.fertilizer, result.protection, result.harvest].map((dom) => {
                const col = severityColor(dom.severity);
                return (
                  <View key={dom.domain} style={[styles.domainBox, { borderLeftColor: col }]}>
                    <View style={styles.domainTopRow}>
                      <Text style={[styles.domainActionBadge, { color: col, backgroundColor: `${col}15` }]}>
                        {dom.action_code.replace(/_/g, ' ')}
                      </Text>
                      <View style={[styles.confBadge, dom.confidence === 'sourced' ? styles.confSourced : styles.confHeuristic]}>
                        <Text style={[styles.confBadgeText, dom.confidence === 'sourced' ? { color: '#15803D' } : { color: '#B45309' }]}>
                          {dom.confidence.toUpperCase()} · T{dom.precedence_tier}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.domainTitle}>{isUrdu ? dom.title_ur : dom.title_en}</Text>
                    <Text style={styles.domainAdvice}>{isUrdu ? dom.advice_ur : dom.advice_en}</Text>
                    <Text style={styles.domainCitation}>📚 {dom.citation}</Text>
                  </View>
                );
              })}

              {/* Step-by-Step Sequential Fertilizer Calculation */}
              <View style={styles.fertPlanBox}>
                <View style={styles.fertPlanHeader}>
                  <MaterialCommunityIcons name="calculator-variant" size={17} color="#15803D" />
                  <Text style={styles.fertPlanTitle}>
                    {isUrdu
                      ? `مرحلہ وار کھاد حساب (${result.fertilizer_plan.area_acres} ایکڑ)`
                      : `Step-by-Step Fertilizer Mix (${result.fertilizer_plan.area_acres} ac)`}
                  </Text>
                </View>
                <Text style={styles.fertMeta}>
                  {result.fertilizer_plan.brand_resolved} · {isUrdu ? result.fertilizer_plan.fertilizer_type_label_ur : result.fertilizer_plan.fertilizer_type_label_en}
                </Text>

                <View style={styles.bagsRow}>
                  {result.fertilizer_plan.bags_summary.map((b) => (
                    <View key={b.product_key} style={styles.bagPill}>
                      <Text style={styles.bagQty}>{b.bags_per_acre} /ac</Text>
                      <Text style={styles.bagName} numberOfLines={1}>{b.name_en}</Text>
                      <Text style={styles.bagTotal}>Total: {b.total_bags} bags</Text>
                    </View>
                  ))}
                </View>

                {(isUrdu ? result.fertilizer_plan.step_by_step_ur : result.fertilizer_plan.step_by_step_en).map((st, idx) => (
                  <Text key={idx} style={styles.stepLine}>• {st}</Text>
                ))}

                <Text style={styles.costLine}>
                  Est. PKR {Math.round(result.fertilizer_plan.estimated_cost_per_acre_pkr).toLocaleString()}/ac · Total PKR{' '}
                  {Math.round(result.fertilizer_plan.estimated_total_cost_pkr).toLocaleString()} (prices as of {result.fertilizer_plan.prices_as_of})
                </Text>
              </View>
            </View>
          )}
        </ScrollView>

        {/* Thumb-Zone Sticky Simulate CTA */}
        <View style={styles.stickyDock}>
          <TouchableOpacity
            style={[styles.runBtn, evaluateMutation.isPending && { opacity: 0.75 }]}
            disabled={evaluateMutation.isPending}
            activeOpacity={0.85}
            onPress={() => runEvaluation()}>
            {evaluateMutation.isPending ? (
              <>
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text style={styles.runBtnText}>{isUrdu ? 'حساب لگایا جا رہا ہے...' : 'Evaluating Rules...'}</Text>
              </>
            ) : (
              <>
                <Ionicons name="flask" size={18} color="#FFFFFF" />
                <Text style={styles.runBtnText}>{isUrdu ? 'منظرنامہ چلائیں' : 'Run Deterministic Simulation'}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontFamily: FontFamily.bold, color: '#0F172A' },
  headerSub: { fontFamily: FontFamily.regular, fontSize: 11.5, color: 'rgba(15, 23, 42, 0.62)', marginTop: 1 },
  scroll: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 28 },
  sectionOverline: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    letterSpacing: 0.6,
    color: '#64748B',
    marginBottom: -4,
  },
  presetsRow: { gap: 8, paddingVertical: 4 },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  presetChipText: { fontFamily: FontFamily.bold, fontSize: 12 },
  card: { ...CardStyle, borderRadius: Radius.xl, padding: 18 },
  cardTitle: { fontFamily: FontFamily.bold, fontSize: 14.5, color: '#0F172A', marginBottom: 8 },
  fieldLabel: { fontFamily: FontFamily.semiBold, fontSize: 11.5, color: '#475569', marginTop: 10, marginBottom: 6 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  chipActive: { backgroundColor: '#16A34A', borderColor: '#16A34A' },
  chipActiveBlue: { backgroundColor: '#0284C7', borderColor: '#0284C7' },
  chipActiveAmber: { backgroundColor: '#D97706', borderColor: '#D97706' },
  chipText: { fontFamily: FontFamily.medium, fontSize: 11.5, color: '#334155' },
  chipTextActive: { fontFamily: FontFamily.bold, color: '#FFFFFF' },
  inlineRow: { flexDirection: 'row', gap: 10 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  switchLabel: { fontFamily: FontFamily.semiBold, fontSize: 12.5, color: '#0F172A' },
  switchSub: { fontFamily: FontFamily.regular, fontSize: 11, color: '#64748B', marginTop: 1 },
  steppersGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stepperBox: {
    width: '48%',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  stepperLabel: { fontFamily: FontFamily.semiBold, fontSize: 11, color: '#64748B', marginBottom: 6 },
  stepperControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepperBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperVal: { ...MetricNumberStyle, fontSize: 13.5, color: '#0F172A' },
  resultsCard: { ...CardStyle, borderRadius: Radius.xl, padding: 18, gap: 12 },
  resultsHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resultsOverline: { fontFamily: FontFamily.bold, fontSize: 10, color: '#16A34A', letterSpacing: 0.5 },
  resultsHeading: { fontFamily: FontFamily.extraBold, fontSize: 16, color: '#0F172A', marginTop: 2 },
  hashPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  hashPillText: { fontFamily: FontFamily.bold, fontSize: 10.5, fontVariant: ['tabular-nums'], color: '#475569' },
  degradedBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: 10,
  },
  degradedText: { flex: 1, fontFamily: FontFamily.medium, fontSize: 12, color: '#92400E', lineHeight: 17 },
  domainBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    padding: 12,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 4,
  },
  domainTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  domainActionBadge: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    overflow: 'hidden',
  },
  confBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  confSourced: { backgroundColor: '#DCFCE7' },
  confHeuristic: { backgroundColor: '#FEF3C7' },
  confBadgeText: { fontFamily: FontFamily.bold, fontSize: 9.5 },
  domainTitle: { fontFamily: FontFamily.bold, fontSize: 13.5, color: '#0F172A', marginTop: 2 },
  domainAdvice: { fontFamily: FontFamily.regular, fontSize: 12.5, lineHeight: 18, color: 'rgba(15, 23, 42, 0.80)' },
  domainCitation: { fontFamily: FontFamily.medium, fontSize: 10.5, color: '#64748B', marginTop: 2 },
  fertPlanBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: Radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    gap: 6,
  },
  fertPlanHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fertPlanTitle: { fontFamily: FontFamily.bold, fontSize: 13.5, color: '#15803D' },
  fertMeta: { fontFamily: FontFamily.medium, fontSize: 11.5, color: '#166534' },
  bagsRow: { flexDirection: 'row', gap: 8, marginVertical: 4 },
  bagPill: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.sm,
    padding: 8,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    alignItems: 'center',
  },
  bagQty: { ...MetricNumberStyle, fontSize: 14, color: '#15803D' },
  bagName: { fontFamily: FontFamily.semiBold, fontSize: 10.5, color: '#0F172A', marginTop: 2 },
  bagTotal: { fontFamily: FontFamily.medium, fontSize: 10, color: '#64748B', marginTop: 1 },
  stepLine: { fontFamily: FontFamily.regular, fontSize: 11.5, color: '#14532D', lineHeight: 17 },
  costLine: { fontFamily: FontFamily.bold, fontSize: 11.5, color: '#15803D', marginTop: 4 },
  stickyDock: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: 'rgba(15, 23, 42, 0.08)',
  },
  runBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    minHeight: 50,
    borderRadius: Radius.md,
    ...PrimaryButtonShadow,
  },
  runBtnText: { fontFamily: FontFamily.bold, fontSize: 14.5, color: '#FFFFFF' },
});
