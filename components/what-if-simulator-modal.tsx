import React, { useState, useEffect, useRef } from 'react';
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
  FontFamily,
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

type ActiveTab = 'setup' | 'advice';
type ExpandableKey = 'soil' | 'fertility' | 'variety' | 'fertType' | 'brand' | 'sowing' | null;

const STAGES = [
  { idx: 0, en: 'Tillering', ur: 'شاخیں بننا', das: 23 },
  { idx: 1, en: 'Jointing', ur: 'گولی بننا', das: 50 },
  { idx: 2, en: 'Booting', ur: 'گوبھ', das: 75 },
  { idx: 3, en: 'Flowering', ur: 'بور آنا', das: 95 },
  { idx: 4, en: 'Grain Fill', ur: 'دانہ بننا', das: 116 },
  { idx: 5, en: 'Maturity', ur: 'پکائی', das: 138 },
];

const SOIL_TEXTURES = [
  { key: 'Sandy Loam', en: 'Sandy Loam', ur: 'ریتلی مٹی' },
  { key: 'Loam', en: 'Loam', ur: 'زرخیز مٹی (بھل)' },
  { key: 'Clay Loam', en: 'Clay Loam', ur: 'چکنی میرا مٹی' },
  { key: 'Clay', en: 'Clay', ur: 'چکنی مٹی' },
];

const FERTILITIES = [
  { key: 'poor', en: 'Poor (Low Nutrients)', ur: 'کمزور زمین' },
  { key: 'medium', en: 'Medium (Average)', ur: 'درمیانی زمین' },
  { key: 'fertile', en: 'Fertile (Rich)', ur: 'زرخیز زمین' },
];

const VARIETIES = [
  { key: 'Akbar-2019', en: 'Akbar-2019', ur: 'اکبر-2019' },
  { key: 'Dilkash-2020', en: 'Dilkash-2020', ur: 'دلکش-2020' },
  { key: 'Subhani-2021', en: 'Subhani-2021', ur: 'سبحانی-2021' },
  { key: 'Fakhar-e-Bhakkar', en: 'Fakhar-e-Bhakkar', ur: 'فخرِ بھکر' },
];

const FERT_TYPES = [
  { key: 'dap_urea', en: 'DAP + Urea', ur: 'ڈی اے پی + یوریا' },
  { key: 'nitrophos_can', en: 'Nitrophos + CAN', ur: 'نائٹروفاس + کین' },
  { key: 'ssp_urea', en: 'SSP + Urea', ur: 'ایس ایس پی + یوریا' },
  { key: 'organic_urea', en: 'Organic + Urea', ur: 'دیسی کھاد + یوریا' },
];

const BRANDS = [
  { key: 'FFC', en: 'FFC (Sona)', ur: 'ایف ایف سی (سونا)' },
  { key: 'Engro', en: 'Engro (Zarkhez)', ur: 'اینگرو (زرخیز)' },
  { key: 'Fatima', en: 'Fatima (Sarsabz)', ur: 'فاطمہ (سرسبز)' },
];

const SOWING_METHODS = [
  { key: 'Drill Sowing', en: 'Drill Sowing', ur: 'ڈرل کاشت' },
  { key: 'Raised Bed Planter', en: 'Raised Bed Planter', ur: 'بیڈ پلانٹر' },
  { key: 'Broadcasting', en: 'Broadcasting', ur: 'چھٹہ کاشت' },
];

const QUICK_SCENARIOS = [
  {
    id: 'wind_heat_conflict',
    titleEn: 'Hot & Windy',
    titleUr: 'گرمی اور تیز ہوا',
    descEn: '35°C with strong gusts at flowering',
    descUr: 'بور کے وقت 35°C اور تیز جھکڑ',
    icon: 'thunderstorm-outline' as const,
    accent: '#DC2626',
    softBg: '#FEF2F2',
    state: {
      stageIndex: 3, das: 95, soilTexture: 'Clay Loam', soilFertility: 'medium',
      isSaline: false, variety: 'Akbar-2019', fertType: 'dap_urea', brand: 'FFC',
      sowing: 'Drill Sowing', tempC: 35, rhPct: 26, windKmh: 18, gustKmh: 27,
      rain48Mm: 0, wetHours: 0, aphids: 0, simulateOffline: false,
    },
  },
  {
    id: 'rain_leaching',
    titleEn: 'Heavy Rain Ahead',
    titleUr: 'تیز بارش کا امکان',
    descEn: '22 mm rain before urea top-dress',
    descUr: 'یوریا سے پہلے 22 ملی میٹر بارش',
    icon: 'rainy-outline' as const,
    accent: '#2563EB',
    softBg: '#EFF6FF',
    state: {
      stageIndex: 0, das: 22, soilTexture: 'Sandy Loam', soilFertility: 'poor',
      isSaline: true, variety: 'Fakhar-e-Bhakkar', fertType: 'nitrophos_can', brand: 'Fatima',
      sowing: 'Raised Bed Planter', tempC: 19, rhPct: 72, windKmh: 9, gustKmh: 12,
      rain48Mm: 22, wetHours: 2, aphids: 0, simulateOffline: false,
    },
  },
  {
    id: 'rust_epidemic',
    titleEn: 'Cool & Humid',
    titleUr: 'ٹھنڈا اور نم موسم',
    descEn: 'High yellow rust risk at booting',
    descUr: 'گوبھ پر زرد کنگی کا شدید خطرہ',
    icon: 'water-outline' as const,
    accent: '#D97706',
    softBg: '#FFFBEB',
    state: {
      stageIndex: 2, das: 76, soilTexture: 'Clay Loam', soilFertility: 'medium',
      isSaline: false, variety: 'Dilkash-2020', fertType: 'dap_urea', brand: 'Engro',
      sowing: 'Drill Sowing', tempC: 15, rhPct: 93, windKmh: 7, gustKmh: 10,
      rain48Mm: 2, wetHours: 10, aphids: 0, simulateOffline: false,
    },
  },
  {
    id: 'weather_outage',
    titleEn: 'No Weather Data',
    titleUr: 'موسم کے بغیر مشورہ',
    descEn: 'Offline fallback crop guidance',
    descUr: 'انٹرنیٹ نہ ہونے پر بنیادی رہنمائی',
    icon: 'cloud-offline-outline' as const,
    accent: '#475569',
    softBg: '#F1F5F9',
    state: {
      stageIndex: 0, das: 23, soilTexture: 'Loam', soilFertility: 'medium',
      isSaline: false, variety: 'Akbar-2019', fertType: 'dap_urea', brand: 'FFC',
      sowing: 'Drill Sowing', tempC: 20, rhPct: 55, windKmh: 7, gustKmh: 9,
      rain48Mm: 0, wetHours: 0, aphids: 0, simulateOffline: true,
    },
  },
];

function formatBagCount(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

export function WhatIfSimulatorModal({ visible, onClose, initialField }: WhatIfSimulatorModalProps) {
  const { language, fontMultiplier } = useApp();
  const isUrdu = language === 'ur';
  const evaluateMutation = useEvaluateDecisionMutation();
  const scrollRef = useRef<ScrollView>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('setup');
  const [expandedRow, setExpandedRow] = useState<ExpandableKey>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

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

  const runEvaluation = async (overridePayload?: DecisionEvaluatePayloadDTO, switchToAdvice = true) => {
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
      if (switchToAdvice) {
        setActiveTab('advice');
        scrollRef.current?.scrollTo({ y: 0, animated: true });
      }
    } catch {
      // Handled by evaluateMutation.isError banner
    }
  };

  useEffect(() => {
    if (visible && !result && !evaluateMutation.isPending) {
      // Pre-evaluate silently in background so switching to Advice tab is instant
      runEvaluation(undefined, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const applyPreset = (preset: (typeof QUICK_SCENARIOS)[number]) => {
    const s = preset.state;
    setSelectedPresetId(preset.id);
    setExpandedRow(null);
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

    runEvaluation(
      {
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
      },
      true
    );
  };

  if (!visible) return null;

  const currentStage = STAGES[stageIndex] || STAGES[0];
  const labelFor = (list: { key: string; en: string; ur: string }[], key: string) => {
    const found = list.find((item) => item.key === key);
    if (!found) return key;
    return isUrdu ? found.ur : found.en;
  };

  const domainMeta = (domain: string) => {
    switch (domain) {
      case 'irrigation':
        return {
          nameEn: 'Watering',
          nameUr: 'آبپاشی',
          icon: 'water-outline' as const,
          iconColor: '#2563EB',
          iconBg: '#EFF6FF',
        };
      case 'fertilizer':
        return {
          nameEn: 'Fertilizer',
          nameUr: 'کھاد',
          icon: 'leaf-outline' as const,
          iconColor: '#16A34A',
          iconBg: '#F0FDF4',
        };
      case 'protection':
        return {
          nameEn: 'Crop Protection',
          nameUr: 'بیماری اور کیڑے',
          icon: 'shield-checkmark-outline' as const,
          iconColor: '#D97706',
          iconBg: '#FFFBEB',
        };
      default:
        return {
          nameEn: 'Harvest',
          nameUr: 'کٹائی',
          icon: 'sunny-outline' as const,
          iconColor: '#B45309',
          iconBg: '#FEF3C7',
        };
    }
  };

  const statusMeta = (severity: string) => {
    if (severity === 'critical') {
      return {
        label: isUrdu ? 'فوری توجہ' : 'Urgent',
        color: '#DC2626',
        bg: '#FEF2F2',
      };
    }
    if (severity === 'high') {
      return {
        label: isUrdu ? 'احتیاط' : 'Caution',
        color: '#B45309',
        bg: '#FFFBEB',
      };
    }
    if (severity === 'normal') {
      return {
        label: isUrdu ? 'معمول کے مطابق' : 'Recommended',
        color: '#1D4ED8',
        bg: '#EFF6FF',
      };
    }
    return {
      label: isUrdu ? 'محفوظ' : 'On Track',
      color: '#15803D',
      bg: '#F0FDF4',
    };
  };

  const toggleExpand = (key: ExpandableKey) => {
    setExpandedRow((prev) => (prev === key ? null : key));
  };

  const renderPickerRow = (
    rowKey: Exclude<ExpandableKey, null>,
    label: string,
    valueText: string,
    options: { key: string; en: string; ur: string }[],
    selectedKey: string,
    onSelect: (key: string) => void,
    isLast = false
  ) => {
    const isOpen = expandedRow === rowKey;
    return (
      <View key={rowKey} style={[!isLast && styles.listDivider]}>
        <TouchableOpacity
          style={styles.settingRow}
          activeOpacity={0.7}
          onPress={() => toggleExpand(rowKey)}>
          <Text style={styles.settingLabel}>{label}</Text>
          <View style={styles.settingRight}>
            <Text style={styles.settingValue} numberOfLines={1}>
              {valueText}
            </Text>
            <Ionicons
              name={isOpen ? 'chevron-up' : 'chevron-down'}
              size={16}
              color="#94A3B8"
            />
          </View>
        </TouchableOpacity>

        {isOpen && (
          <View style={styles.optionsPanel}>
            {options.map((opt) => {
              const active = opt.key === selectedKey;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[styles.optionRow, active && styles.optionRowActive]}
                  activeOpacity={0.75}
                  onPress={() => {
                    onSelect(opt.key);
                    setSelectedPresetId(null);
                    setExpandedRow(null);
                  }}>
                  <Text style={[styles.optionText, active && styles.optionTextActive]}>
                    {isUrdu ? opt.ur : opt.en}
                  </Text>
                  {active && <Ionicons name="checkmark" size={17} color="#16A34A" />}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  const renderWeatherRow = (
    label: string,
    value: number,
    unit: string,
    step: number,
    min: number,
    max: number,
    onChange: (n: number) => void,
    isLast = false
  ) => (
    <View style={[styles.weatherRow, !isLast && styles.listDivider]}>
      <Text style={styles.settingLabel}>{label}</Text>
      <View style={styles.stepperInline}>
        <TouchableOpacity
          style={[styles.stepBtn, value <= min && styles.stepBtnDisabled]}
          disabled={value <= min}
          onPress={() => {
            setSelectedPresetId(null);
            onChange(Math.max(min, value - step));
          }}
          activeOpacity={0.7}>
          <Ionicons name="remove" size={16} color={value <= min ? '#CBD5E1' : '#0F172A'} />
        </TouchableOpacity>
        <Text style={styles.stepValue}>
          {value}
          {unit}
        </Text>
        <TouchableOpacity
          style={[styles.stepBtn, value >= max && styles.stepBtnDisabled]}
          disabled={value >= max}
          onPress={() => {
            setSelectedPresetId(null);
            onChange(Math.min(max, value + step));
          }}
          activeOpacity={0.7}>
          <Ionicons name="add" size={16} color={value >= max ? '#CBD5E1' : '#0F172A'} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      statusBarTranslucent
      onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {/* Clean Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { fontSize: 18 * fontMultiplier }]}>
              {isUrdu ? 'فصل کا منظرنامہ آزمائیں' : 'What-If Scenario Planner'}
            </Text>
            <Text style={styles.headerSub}>
              {isUrdu
                ? 'موسم یا زمین بدل کر اپنی گندم کا مشورہ دیکھیں'
                : 'See how weather or field changes affect your wheat advice'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={20} color="#0F172A" />
          </TouchableOpacity>
        </View>

        {/* Clean 2-Tab Segmented Control */}
        <View style={styles.segmentWrap}>
          <View style={styles.segmentTrack}>
            <TouchableOpacity
              style={[styles.segmentBtn, activeTab === 'setup' && styles.segmentBtnActive]}
              activeOpacity={0.85}
              onPress={() => {
                setActiveTab('setup');
                scrollRef.current?.scrollTo({ y: 0, animated: false });
              }}>
              <Ionicons
                name="options-outline"
                size={15}
                color={activeTab === 'setup' ? '#0F172A' : '#64748B'}
              />
              <Text style={[styles.segmentText, activeTab === 'setup' && styles.segmentTextActive]}>
                {isUrdu ? 'ترتیبات' : 'Scenario Setup'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.segmentBtn, activeTab === 'advice' && styles.segmentBtnActive]}
              activeOpacity={0.85}
              onPress={() => {
                setActiveTab('advice');
                scrollRef.current?.scrollTo({ y: 0, animated: false });
                if (!result && !evaluateMutation.isPending) {
                  runEvaluation(undefined, true);
                }
              }}>
              <Ionicons
                name="checkmark-circle-outline"
                size={15}
                color={activeTab === 'advice' ? '#16A34A' : '#64748B'}
              />
              <Text style={[styles.segmentText, activeTab === 'advice' && styles.segmentTextActive]}>
                {isUrdu ? 'تجویز کردہ مشورہ' : 'Advice'}
              </Text>
              {result && <View style={styles.readyDot} />}
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          {evaluateMutation.isError && (
            <BackendReachabilityBanner
              isUrdu={isUrdu}
              error={evaluateMutation.error}
              onRetry={() => runEvaluation()}
              style={{ marginHorizontal: 0 }}
            />
          )}

          {activeTab === 'setup' ? (
            <>
              {/* Quick Scenarios (Uniform 2x2 Grid) */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionTitle}>
                  {isUrdu ? 'فوری منظرنامے' : 'Quick Scenarios'}
                </Text>
                <View style={styles.presetGrid}>
                  {QUICK_SCENARIOS.map((preset) => {
                    const isSelected = selectedPresetId === preset.id;
                    return (
                      <TouchableOpacity
                        key={preset.id}
                        style={[
                          styles.presetCard,
                          isSelected && { borderColor: preset.accent, backgroundColor: preset.softBg },
                        ]}
                        activeOpacity={0.8}
                        onPress={() => applyPreset(preset)}>
                        <View style={[styles.presetIconBox, { backgroundColor: preset.softBg }]}>
                          <Ionicons name={preset.icon} size={18} color={preset.accent} />
                        </View>
                        <Text style={styles.presetTitle} numberOfLines={1}>
                          {isUrdu ? preset.titleUr : preset.titleEn}
                        </Text>
                        <Text style={styles.presetDesc} numberOfLines={2}>
                          {isUrdu ? preset.descUr : preset.descEn}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Growth Stage (Uniform 3x2 Grid) */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionTitle}>
                  {isUrdu ? 'فصل کا مرحلہ' : 'Crop Stage'}
                </Text>
                <View style={styles.stageGrid}>
                  {STAGES.map((st) => {
                    const active = stageIndex === st.idx;
                    return (
                      <TouchableOpacity
                        key={st.idx}
                        style={[styles.stageCell, active && styles.stageCellActive]}
                        activeOpacity={0.8}
                        onPress={() => {
                          setSelectedPresetId(null);
                          setStageIndex(st.idx);
                          setDas(st.das);
                        }}>
                        <Text style={[styles.stageName, active && styles.stageNameActive]} numberOfLines={1}>
                          {isUrdu ? st.ur : st.en}
                        </Text>
                        <Text style={[styles.stageDay, active && styles.stageDayActive]}>
                          {isUrdu ? `دن ${st.das}` : `Day ${st.das}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Field & Fertilizer Grouped Settings Sheet */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionTitle}>
                  {isUrdu ? 'زمین، بیج اور کھاد' : 'Field & Fertilizer'}
                </Text>
                <View style={styles.groupCard}>
                  {renderPickerRow(
                    'soil',
                    isUrdu ? 'زمین کی قسم' : 'Soil Type',
                    labelFor(SOIL_TEXTURES, soilTexture),
                    SOIL_TEXTURES,
                    soilTexture,
                    setSoilTexture
                  )}
                  {renderPickerRow(
                    'fertility',
                    isUrdu ? 'زمین کی طاقت' : 'Soil Strength',
                    labelFor(FERTILITIES, soilFertility),
                    FERTILITIES,
                    soilFertility,
                    setSoilFertility
                  )}
                  <View style={[styles.settingRow, styles.listDivider]}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={styles.settingLabel}>
                        {isUrdu ? 'کلراٹھی زمین' : 'Saline / Alkaline Soil'}
                      </Text>
                      <Text style={styles.settingHint}>
                        {isUrdu
                          ? 'زنک اور اضافی پانی کا مشورہ شامل ہوگا'
                          : 'Adds zinc guidance and extra salt-flushing water'}
                      </Text>
                    </View>
                    <Switch
                      value={isSaline}
                      onValueChange={(v) => {
                        setSelectedPresetId(null);
                        setIsSaline(v);
                      }}
                      trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                      thumbColor={isSaline ? '#16A34A' : '#FFFFFF'}
                    />
                  </View>
                  {renderPickerRow(
                    'variety',
                    isUrdu ? 'گندم کی قسم' : 'Wheat Variety',
                    labelFor(VARIETIES, variety),
                    VARIETIES,
                    variety,
                    setVariety
                  )}
                  {renderPickerRow(
                    'fertType',
                    isUrdu ? 'کھاد کا طریقہ' : 'Fertilizer Plan',
                    labelFor(FERT_TYPES, fertType),
                    FERT_TYPES,
                    fertType,
                    setFertType
                  )}
                  {renderPickerRow(
                    'brand',
                    isUrdu ? 'کھاد کمپنی' : 'Fertilizer Brand',
                    labelFor(BRANDS, brand),
                    BRANDS,
                    brand,
                    setBrand
                  )}
                  {renderPickerRow(
                    'sowing',
                    isUrdu ? 'کاشت کا طریقہ' : 'Sowing Method',
                    labelFor(SOWING_METHODS, sowing),
                    SOWING_METHODS,
                    sowing,
                    setSowing,
                    true
                  )}
                </View>
              </View>

              {/* Weather & Field Conditions Grouped Sheet */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionTitle}>
                  {isUrdu ? 'موسم اور کھیت کا معائنہ' : 'Weather & Field Check'}
                </Text>
                <View style={styles.groupCard}>
                  <View style={[styles.settingRow, !simulateOffline && styles.listDivider]}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={styles.settingLabel}>
                        {isUrdu ? 'موسم کے بغیر آزمائیں' : 'Test without weather forecast'}
                      </Text>
                      <Text style={styles.settingHint}>
                        {isUrdu
                          ? 'انٹرنیٹ نہ ہونے کی صورت میں بنیادی مشورہ دیکھیں'
                          : 'Simulates an offline day with no forecast available'}
                      </Text>
                    </View>
                    <Switch
                      value={simulateOffline}
                      onValueChange={(v) => {
                        setSelectedPresetId(null);
                        setSimulateOffline(v);
                      }}
                      trackColor={{ false: '#CBD5E1', true: '#FCA5A5' }}
                      thumbColor={simulateOffline ? '#DC2626' : '#FFFFFF'}
                    />
                  </View>

                  {!simulateOffline && (
                    <>
                      {renderWeatherRow(isUrdu ? 'درجہ حرارت' : 'Temperature', tempC, '°C', 2, 6, 44, setTempC)}
                      {renderWeatherRow(isUrdu ? 'ہوا میں نمی' : 'Humidity', rhPct, '%', 5, 15, 98, setRhPct)}
                      {renderWeatherRow(isUrdu ? 'ہوا کی رفتار' : 'Wind Speed', windKmh, ' km/h', 2, 0, 40, setWindKmh)}
                      {renderWeatherRow(isUrdu ? 'تیز جھکڑ' : 'Wind Gusts', gustKmh, ' km/h', 3, 2, 50, setGustKmh)}
                      {renderWeatherRow(isUrdu ? 'متوقع بارش (48 گھنٹے)' : 'Expected Rain (48h)', rain48Mm, ' mm', 4, 0, 80, setRain48Mm)}
                      {renderWeatherRow(isUrdu ? 'سست تیلا فی شاخ' : 'Aphids per Stem', aphids, '', 5, 0, 60, setAphids, true)}
                    </>
                  )}
                </View>
              </View>
            </>
          ) : (
            /* TAB 2: HUMAN-FRIENDLY ADVICE VIEW */
            <>
              {/* Clean Scenario Summary Strip */}
              <View style={styles.summaryStrip}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.summaryPrimary}>
                    {isUrdu ? currentStage.ur : currentStage.en}, {labelFor(SOIL_TEXTURES, soilTexture)}, {variety}
                  </Text>
                  <Text style={styles.summarySecondary}>
                    {simulateOffline
                      ? isUrdu
                        ? 'موسمی ڈیٹا کے بغیر (آف لائن موڈ)'
                        : 'Offline mode (no weather forecast)'
                      : isUrdu
                        ? `${tempC}°C، نمی ${rhPct}%، ہوا ${windKmh} کلومیٹر/گھنٹہ، بارش ${rain48Mm} ملی میٹر`
                        : `${tempC}°C, ${rhPct}% humidity, ${windKmh} km/h wind, ${rain48Mm} mm rain`}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => setActiveTab('setup')}
                  activeOpacity={0.75}>
                  <Text style={styles.editBtnText}>{isUrdu ? 'تبدیل کریں' : 'Edit'}</Text>
                </TouchableOpacity>
              </View>

              {evaluateMutation.isPending && !result ? (
                <View style={styles.loadingCard}>
                  <ActivityIndicator size="small" color="#16A34A" />
                  <Text style={styles.loadingText}>
                    {isUrdu ? 'مشورہ تیار کیا جا رہا ہے...' : 'Preparing your wheat advice...'}
                  </Text>
                </View>
              ) : result ? (
                <>
                  {result.degraded_notice_en && (
                    <View style={styles.noticeCard}>
                      <Ionicons name="cloud-offline-outline" size={18} color="#B45309" />
                      <Text style={styles.noticeText}>
                        {isUrdu ? result.degraded_notice_ur : result.degraded_notice_en}
                      </Text>
                    </View>
                  )}

                  {/* 4 Clear Action Cards */}
                  <View style={styles.adviceStack}>
                    {[result.irrigation, result.fertilizer, result.protection, result.harvest].map((dom) => {
                      const dMeta = domainMeta(dom.domain);
                      const sMeta = statusMeta(dom.severity);
                      return (
                        <View key={dom.domain} style={styles.adviceCard}>
                          <View style={styles.adviceTopRow}>
                            <View style={styles.adviceDomainRow}>
                              <View style={[styles.domainIconBox, { backgroundColor: dMeta.iconBg }]}>
                                <Ionicons name={dMeta.icon} size={17} color={dMeta.iconColor} />
                              </View>
                              <Text style={styles.domainLabel}>
                                {isUrdu ? dMeta.nameUr : dMeta.nameEn}
                              </Text>
                            </View>
                            <View style={[styles.statusBadge, { backgroundColor: sMeta.bg }]}>
                              <Text style={[styles.statusBadgeText, { color: sMeta.color }]}>
                                {sMeta.label}
                              </Text>
                            </View>
                          </View>

                          <Text style={styles.adviceTitle}>
                            {isUrdu ? dom.title_ur : dom.title_en}
                          </Text>
                          <Text style={styles.adviceBody}>
                            {isUrdu ? dom.advice_ur : dom.advice_en}
                          </Text>
                        </View>
                      );
                    })}
                  </View>

                  {/* Clean Fertilizer Bag Guide */}
                  <View style={styles.fertCard}>
                    <View style={styles.fertHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fertTitle}>
                          {isUrdu ? 'کھاد کی مقدار' : 'Fertilizer Bag Guide'}
                        </Text>
                        <Text style={styles.fertSub}>
                          {isUrdu
                            ? `${result.fertilizer_plan.fertilizer_type_label_ur} (${result.fertilizer_plan.area_acres} ایکڑ)`
                            : `${result.fertilizer_plan.fertilizer_type_label_en} for ${result.fertilizer_plan.area_acres} acres`}
                        </Text>
                      </View>
                      <View style={styles.brandTag}>
                        <Text style={styles.brandTagText}>{result.fertilizer_plan.brand_resolved}</Text>
                      </View>
                    </View>

                    <View style={styles.bagList}>
                      {result.fertilizer_plan.bags_summary.map((b, idx) => (
                        <View
                          key={b.product_key}
                          style={[
                            styles.bagRow,
                            idx < result.fertilizer_plan.bags_summary.length - 1 && styles.listDivider,
                          ]}>
                          <Text style={styles.bagProductName}>{b.name_en}</Text>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={styles.bagPerAcre}>
                              {formatBagCount(b.bags_per_acre)}{' '}
                              {isUrdu ? 'بوری فی ایکڑ' : 'bags / acre'}
                            </Text>
                            <Text style={styles.bagTotalText}>
                              {isUrdu
                                ? `کل ${formatBagCount(b.total_bags)} بوریاں`
                                : `${formatBagCount(b.total_bags)} bags total`}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>

                    <View style={styles.costSummaryRow}>
                      <Text style={styles.costLabel}>
                        {isUrdu ? 'اندازاً لاگت' : 'Estimated Cost'}
                      </Text>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.costTotal}>
                          Rs {Math.round(result.fertilizer_plan.estimated_total_cost_pkr).toLocaleString()}
                        </Text>
                        <Text style={styles.costPerAcre}>
                          Rs {Math.round(result.fertilizer_plan.estimated_cost_per_acre_pkr).toLocaleString()}{' '}
                          {isUrdu ? 'فی ایکڑ' : 'per acre'}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Optional Collapsible Calculation & References */}
                  <TouchableOpacity
                    style={styles.detailsToggle}
                    activeOpacity={0.75}
                    onPress={() => setShowDetails((prev) => !prev)}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <MaterialCommunityIcons name="book-open-outline" size={16} color="#475569" />
                      <Text style={styles.detailsToggleText}>
                        {isUrdu ? 'حساب اور زرعی حوالہ جات دیکھیں' : 'How this was calculated'}
                      </Text>
                    </View>
                    <Ionicons
                      name={showDetails ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#64748B"
                    />
                  </TouchableOpacity>

                  {showDetails && (
                    <View style={styles.detailsBox}>
                      <Text style={styles.detailsHeading}>
                        {isUrdu ? 'کھاد کا حساب' : 'Fertilizer breakdown'}
                      </Text>
                      {(isUrdu
                        ? result.fertilizer_plan.step_by_step_ur
                        : result.fertilizer_plan.step_by_step_en
                      ).map((st, idx) => (
                        <Text key={idx} style={styles.detailsLine}>
                          • {st}
                        </Text>
                      ))}

                      <Text style={[styles.detailsHeading, { marginTop: 12 }]}>
                        {isUrdu ? 'زرعی حوالہ جات' : 'Agronomic sources'}
                      </Text>
                      {[result.irrigation, result.fertilizer, result.protection, result.harvest].map(
                        (dom) => (
                          <Text key={dom.domain} style={styles.detailsLine}>
                            • {isUrdu ? domainMeta(dom.domain).nameUr : domainMeta(dom.domain).nameEn}:{' '}
                            {dom.citation}
                          </Text>
                        )
                      )}
                    </View>
                  )}
                </>
              ) : null}
            </>
          )}
        </ScrollView>

        {/* Clean Sticky Action Bar */}
        <View style={styles.stickyDock}>
          {activeTab === 'setup' ? (
            <TouchableOpacity
              style={[styles.primaryBtn, evaluateMutation.isPending && { opacity: 0.75 }]}
              disabled={evaluateMutation.isPending}
              activeOpacity={0.85}
              onPress={() => runEvaluation(undefined, true)}>
              {evaluateMutation.isPending ? (
                <>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>
                    {isUrdu ? 'مشورہ تیار ہو رہا ہے...' : 'Updating advice...'}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.primaryBtnText}>
                    {isUrdu ? 'تازہ مشورہ دیکھیں' : 'See Updated Advice'}
                  </Text>
                  <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                </>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.secondaryBtn}
              activeOpacity={0.8}
              onPress={() => {
                setActiveTab('setup');
                scrollRef.current?.scrollTo({ y: 0, animated: false });
              }}>
              <Ionicons name="options-outline" size={17} color="#0F172A" />
              <Text style={styles.secondaryBtnText}>
                {isUrdu ? 'منظرنامہ تبدیل کریں' : 'Change Scenario'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    gap: 12,
  },
  headerTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  headerSub: {
    fontFamily: FontFamily.regular,
    fontSize: 12.5,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentWrap: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  segmentTrack: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: Radius.md,
    padding: 3,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  segmentBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  segmentText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: '#64748B',
  },
  segmentTextActive: {
    color: '#0F172A',
  },
  readyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16A34A',
  },
  scroll: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    padding: 20,
    gap: 22,
    paddingBottom: 32,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 14.5,
    color: '#0F172A',
    paddingHorizontal: 2,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  presetCard: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  presetIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  presetTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
    color: '#0F172A',
  },
  presetDesc: {
    fontFamily: FontFamily.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#64748B',
  },
  stageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
  },
  stageCell: {
    width: '31.8%',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  stageCellActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
    borderWidth: 1.5,
  },
  stageName: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12.5,
    color: '#334155',
  },
  stageNameActive: {
    fontFamily: FontFamily.bold,
    color: '#15803D',
  },
  stageDay: {
    fontFamily: FontFamily.regular,
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
  },
  stageDayActive: {
    color: '#16A34A',
    fontFamily: FontFamily.medium,
  },
  groupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  listDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 52,
  },
  settingLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 13.5,
    color: '#0F172A',
  },
  settingHint: {
    fontFamily: FontFamily.regular,
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
  },
  settingRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '55%',
  },
  settingValue: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13.5,
    color: '#16A34A',
  },
  optionsPanel: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 4,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  optionRowActive: {
    backgroundColor: '#F0FDF4',
  },
  optionText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    color: '#334155',
  },
  optionTextActive: {
    fontFamily: FontFamily.bold,
    color: '#15803D',
  },
  weatherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  stepperInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnDisabled: {
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  stepValue: {
    ...MetricNumberStyle,
    fontSize: 13.5,
    color: '#0F172A',
    minWidth: 64,
    textAlign: 'center',
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  summaryPrimary: {
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
    color: '#0F172A',
  },
  summarySecondary: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  editBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.sm,
    backgroundColor: '#F1F5F9',
  },
  editBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12.5,
    color: '#0F172A',
  },
  loadingCard: {
    ...CardStyle,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontFamily: FontFamily.medium,
    fontSize: 13.5,
    color: '#475569',
  },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: 14,
  },
  noticeText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12.5,
    color: '#92400E',
    lineHeight: 18,
  },
  adviceStack: {
    gap: 12,
  },
  adviceCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  adviceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  adviceDomainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  domainIconBox: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  domainLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: '#475569',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  statusBadgeText: {
    fontFamily: FontFamily.bold,
    fontSize: 11.5,
  },
  adviceTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 15,
    color: '#0F172A',
    lineHeight: 21,
  },
  adviceBody: {
    fontFamily: FontFamily.regular,
    fontSize: 13.5,
    lineHeight: 20,
    color: '#475569',
  },
  fertCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    gap: 12,
  },
  fertHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  fertTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 15,
    color: '#0F172A',
  },
  fertSub: {
    fontFamily: FontFamily.regular,
    fontSize: 12.5,
    color: '#64748B',
    marginTop: 2,
  },
  brandTag: {
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  brandTagText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11.5,
    color: '#15803D',
  },
  bagList: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  bagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  bagProductName: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13.5,
    color: '#0F172A',
    flex: 1,
    paddingRight: 10,
  },
  bagPerAcre: {
    ...MetricNumberStyle,
    fontSize: 13.5,
    color: '#15803D',
  },
  bagTotalText: {
    fontFamily: FontFamily.regular,
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  costSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  costLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13.5,
    color: '#475569',
  },
  costTotal: {
    ...MetricNumberStyle,
    fontSize: 16,
    color: '#0F172A',
  },
  costPerAcre: {
    fontFamily: FontFamily.regular,
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  detailsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  detailsToggleText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: '#475569',
  },
  detailsBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 5,
    marginTop: -12,
  },
  detailsHeading: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    color: '#0F172A',
    marginBottom: 2,
  },
  detailsLine: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 18,
    color: '#475569',
  },
  stickyDock: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    minHeight: 50,
    borderRadius: Radius.md,
    ...PrimaryButtonShadow,
  },
  primaryBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    minHeight: 48,
    borderRadius: Radius.md,
  },
  secondaryBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14.5,
    color: '#0F172A',
  },
});
