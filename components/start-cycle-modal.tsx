import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp, MapFieldItem } from '@/context/app-context';
import { FieldData } from '@/constants/mock-data';
import { useStartCropCycleMutation } from '@/hooks/use-crop-cycles';
import { BackendReachabilityBanner } from '@/components/backend-reachability-banner';
import { logger } from '@/services/logger';

function formatDateForDisplay(d: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(d.getDate()).padStart(2, '0');
  const mon = months[d.getMonth()];
  const yr = d.getFullYear();
  return `${day} ${mon} ${yr}`;
}

function getTodayFormatted(): string {
  return formatDateForDisplay(new Date());
}

function getDaysAgoFormatted(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return formatDateForDisplay(d);
}

function toLocalIsoDate(d: Date): string {
  const yr = d.getFullYear();
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mon}-${day}`;
}

function normalizeToIsoDate(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const dmyMatch = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mIdx = months.indexOf(dmyMatch[2].toLowerCase());
    if (mIdx >= 0) {
      return toLocalIsoDate(new Date(Number(dmyMatch[3]), mIdx, Number(dmyMatch[1])));
    }
  }
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return toLocalIsoDate(parsed);
  }
  return toLocalIsoDate(new Date());
}

interface StartCycleModalProps {
  visible: boolean;
  field: FieldData | MapFieldItem | null;
  onClose: () => void;
  onSuccess?: (fieldCode: string) => void;
}

const WHEAT_VARIETIES = [
  { name: 'Akbar-2019', note: 'High yield & rust resistance', noteUrdu: 'زیادہ پیداوار، کنگی سے محفوظ' },
  { name: 'Dilkash-20', note: 'Heat tolerant & early maturity', noteUrdu: 'گرمی برداشت، جلدی پکنے والی' },
  { name: 'Fakhar-e-Bhakkar', note: 'Thal & water scarce zones', noteUrdu: 'کم پانی اور ریتلے رقبوں کے لیے' },
  { name: 'Subhani-21', note: 'High grain weight & protein', noteUrdu: 'موٹا دانہ، زیادہ پروٹین' },
];

const SEED_COMPANIES = [
  'Punjab Seed Corporation (PSC)',
  'Fauji Fresh / FFC Seeds',
  'Guard Agricultural Research',
  'ICI Pakistan Seeds',
];

const FERTILIZER_COMPANIES = [
  { name: 'FFC (Fauji Fertilizer Company)', badge: 'Sona Urea & DAP', color: '#15803D' },
  { name: 'Engro Fertilizers', badge: 'Zarkhez Plus & Urea', color: '#0369A1' },
  { name: 'Fatima Fertilizer Group', badge: 'Sarsabz CAN & Nitrophos', color: '#B45309' },
];

const SOWING_METHODS = [
  { id: 'drill', label: 'Drill Sowing (9 inch)', labelUrdu: 'ڈرل کاشت (9 انچ فاصلہ)' },
  { id: 'broadcast', label: 'Broadcasting (Chhatta)', labelUrdu: 'چھٹہ کا روایتی طریقہ' },
  { id: 'bed', label: 'Raised Bed Planter', labelUrdu: 'بیڈ پلانٹر پر کاشت' },
];

const FERTILIZER_TYPES = [
  { key: 'dap_urea', labelEn: 'DAP + Urea', labelUr: 'ڈی اے پی + یوریا' },
  { key: 'nitrophos_can', labelEn: 'Nitrophos + CAN', labelUr: 'نائٹروفاس + کین' },
  { key: 'ssp_urea', labelEn: 'SSP + Urea', labelUr: 'ایس ایس پی + یوریا' },
  { key: 'organic_urea', labelEn: 'Organic/FYM + Urea', labelUr: 'دیسی کھاد + یوریا' },
];

const SOIL_TEXTURES = [
  { key: 'Sandy Loam', labelEn: 'Sandy Loam', labelUr: 'ریتلی مٹی' },
  { key: 'Loam', labelEn: 'Loam', labelUr: 'زرخیز مٹی (بھل)' },
  { key: 'Clay Loam', labelEn: 'Clay Loam', labelUr: 'چکنی میرا مٹی' },
  { key: 'Clay', labelEn: 'Clay', labelUr: 'چکنی مٹی' },
];
const SOIL_FERTILITIES = [
  { key: 'poor', labelEn: 'Poor', labelUr: 'کمزور' },
  { key: 'medium', labelEn: 'Medium', labelUr: 'درمیانی' },
  { key: 'fertile', labelEn: 'Fertile', labelUr: 'زرخیز' },
];
const WATER_SOURCES = [
  { key: 'canal', labelEn: 'Canal (Warabandi)', labelUr: 'نہری (وارابندی)' },
  { key: 'tubewell', labelEn: 'Tube Well', labelUr: 'ٹیوب ویل' },
  { key: 'both', labelEn: 'Canal + Tube Well', labelUr: 'نہری + ٹیوب ویل' },
];
const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function StartCycleModal({ visible, field, onClose, onSuccess }: StartCycleModalProps) {
  const insets = useSafeAreaInsets();
  const { startCropCycle, language, fontMultiplier, t } = useApp();

  const [selectedVariety, setSelectedVariety] = useState('Akbar-2019');
  const [customVariety, setCustomVariety] = useState('');
  const [isCustomVariety, setIsCustomVariety] = useState(false);

  const [selectedSeedCompany, setSelectedSeedCompany] = useState('Punjab Seed Corporation (PSC)');
  const [selectedFertilizerCompany, setSelectedFertilizerCompany] = useState('FFC (Fauji Fertilizer Company)');
  const [selectedFertilizerType, setSelectedFertilizerType] = useState('dap_urea');
  const [selectedSoilTexture, setSelectedSoilTexture] = useState('Clay Loam');
  const [selectedSoilFertility, setSelectedSoilFertility] = useState('medium');
  const [isSalineSoil, setIsSalineSoil] = useState(false);
  const [selectedWaterSource, setSelectedWaterSource] = useState('canal');
  const [warabandiWeekday, setWarabandiWeekday] = useState<number | null>(null);
  const [sowingDate, setSowingDate] = useState(() => getTodayFormatted());
  const [sowingMethod, setSowingMethod] = useState('Drill Sowing (9 inch)');
  const [targetYield, setTargetYield] = useState('55');
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'sending' | 'success'>('idle');
  const [cycleError, setCycleError] = useState<Error | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const startCycleMutation = useStartCropCycleMutation();

  if (!visible || !field) return null;

  const isUrdu = language === 'ur';

  const handleConfirm = async () => {
    if (isCustomVariety && !customVariety.trim()) {
      setValidationError(isUrdu ? 'براہ کرم بیج کی قسم کا نام درج کریں۔' : 'Please enter a custom wheat variety name.');
      return;
    }
    const yieldNum = parseFloat(targetYield);
    if (isNaN(yieldNum) || yieldNum <= 0 || yieldNum > 150) {
      setValidationError(isUrdu ? 'براہ کرم 1 سے 150 من فی ایکڑ کے درمیان ہدف درج کریں۔' : 'Please enter a realistic target yield (1–150 maunds/acre).');
      return;
    }
    setValidationError(null);

    const varietyToUse = isCustomVariety && customVariety.trim() ? customVariety.trim() : selectedVariety;
    const isoSowingDate = normalizeToIsoDate(sowingDate);

    setSubmitStatus('sending');
    setCycleError(null);

    try {
      await startCycleMutation.mutateAsync({
        field_id: field.id,
        wheat_variety: varietyToUse,
        seed_company: selectedSeedCompany,
        fertilizer_company: selectedFertilizerCompany,
        fertilizer_type: selectedFertilizerType,
        sowing_date: isoSowingDate,
        sowing_method: sowingMethod,
        soil_texture: selectedSoilTexture,
        soil_fertility: selectedSoilFertility,
        is_saline: isSalineSoil,
        water_source: selectedWaterSource,
        warabandi_weekday: selectedWaterSource === 'canal' ? warabandiWeekday : null,
      });

      startCropCycle({
        fieldId: field.id,
        wheatVariety: varietyToUse,
        seedCompany: selectedSeedCompany,
        fertilizerCompany: selectedFertilizerCompany,
        sowingDate: isoSowingDate,
        sowingMethod,
        targetYieldMaunds: yieldNum,
      });

      setSubmitStatus('success');
      setTimeout(() => {
        setSubmitStatus('idle');
        onClose();
        if (onSuccess) {
          onSuccess(field.code);
        }
      }, 500);
    } catch (err: any) {
      logger.warn('Backend start crop cycle failed:', err.message);
      setCycleError(err);
      setSubmitStatus('idle');
    }
  };

  const handleOfflineFallback = () => {
    const varietyToUse = isCustomVariety && customVariety.trim() ? customVariety.trim() : selectedVariety;
    const yieldNum = parseFloat(targetYield) || 55.0;
    const isoSowingDate = normalizeToIsoDate(sowingDate);

    startCropCycle({
      fieldId: field.id,
      wheatVariety: varietyToUse,
      seedCompany: selectedSeedCompany,
      fertilizerCompany: selectedFertilizerCompany,
      sowingDate: isoSowingDate,
      sowingMethod,
      targetYieldMaunds: yieldNum,
    });
    setCycleError(null);
    onClose();
    if (onSuccess) {
      onSuccess(field.code);
    }
  };


  const fieldName = 'name' in field ? field.name : field.displayName;
  const fieldAcres = 'acres' in field ? field.acres : field.areaAcres;

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.modalOverlay}>
        <View style={[styles.modalContainer, { paddingBottom: Math.max(insets.bottom + 14, 24) }]}>
          <View style={styles.dragHandle} />
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <MaterialCommunityIcons name="seed" size={24} color="#16A34A" />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.title, { fontSize: 18 * fontMultiplier }]}>
                {language === 'ur' ? 'فصل کا نیا دورانیہ شروع کریں' : 'Start Crop Cycle'}
              </Text>
              <Text style={[styles.subtitle, { fontSize: 13 * fontMultiplier }]}>
                {field.code} · {fieldName} ({fieldAcres} ac)
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Helper Banner */}
          <View style={styles.infoBanner}>
            <Ionicons name="information-circle" size={18} color="#0284C7" style={{ marginTop: 1 }} />
            <Text style={[styles.infoBannerText, { fontSize: 12 * fontMultiplier }]}>
              {language === 'ur'
                ? 'بیج کی قسم اور کھاد کمپنی صرف ایک بار منتخب کریں۔ یہ معلومات فصل کے پورے 140 دن کے شیڈول کے لیے استعمال ہوں گی۔'
                : 'Configure seed variant and fertilizer company once. This establishes your full 140-day watering, weed filtering, and fertilization calendar.'}
            </Text>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.scrollArea}
            contentContainerStyle={{ paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled">
            {/* 1. Wheat Variety (Seed) */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { fontSize: 13 * fontMultiplier }]}>
                {language === 'ur' ? '1. گندم کے بیج کی قسم (Wheat Seed Variant):' : '1. WHEAT SEED VARIETY:'}
              </Text>
              <View style={styles.varietiesGrid}>
                {WHEAT_VARIETIES.map((v) => {
                  const isSelected = !isCustomVariety && selectedVariety === v.name;
                  return (
                    <TouchableOpacity
                      key={v.name}
                      onPress={() => {
                        setSelectedVariety(v.name);
                        setIsCustomVariety(false);
                      }}
                      style={[styles.varietyCard, isSelected && styles.varietyCardSelected]}
                      activeOpacity={0.8}>
                      <View style={styles.varietyCardHeader}>
                        <Text style={[styles.varietyName, isSelected && styles.varietyNameSelected]}>
                          {v.name}
                        </Text>
                        {isSelected && <Ionicons name="checkmark-circle" size={16} color="#16A34A" />}
                      </View>
                      <Text style={styles.varietyNote}>
                        {language === 'ur' ? v.noteUrdu : v.note}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Custom Variety write-in */}
              <TouchableOpacity
                onPress={() => setIsCustomVariety(true)}
                style={[styles.customChip, isCustomVariety && styles.customChipActive]}>
                <Ionicons
                  name="create-outline"
                  size={15}
                  color={isCustomVariety ? '#16A34A' : '#64748B'}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.customChipText, isCustomVariety && styles.customChipTextActive]}>
                  {language === 'ur' ? 'دیگر قسم لکھیں (Other Variant)' : 'Custom / Other Variety'}
                </Text>
              </TouchableOpacity>

              {isCustomVariety && (
                <TextInput
                  value={customVariety}
                  onChangeText={(txt) => {
                    setCustomVariety(txt);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder={language === 'ur' ? 'مثلاً: بھکر سٹار، اجالا 16' : 'e.g., Fakhar-e-Bhakkar, Ujala-16'}
                  placeholderTextColor="#94A3B8"
                  style={[styles.textInput, { marginTop: 8 }, validationError && !customVariety.trim() && styles.textInputError]}
                />
              )}
            </View>

            {/* 2. Seed Supplier Company */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { fontSize: 13 * fontMultiplier }]}>
                {language === 'ur' ? '2. بیج فراہم کنندہ / کمپنی (Seed Supplier):' : '2. SEED CERTIFICATION / SUPPLIER:'}
              </Text>
              <View style={styles.chipsRow}>
                {SEED_COMPANIES.map((sc) => {
                  const isSelected = selectedSeedCompany === sc;
                  return (
                    <TouchableOpacity
                      key={sc}
                      onPress={() => setSelectedSeedCompany(sc)}
                      style={[styles.companyChip, isSelected && styles.companyChipSelected]}
                      activeOpacity={0.8}>
                      <Text style={[styles.companyChipText, isSelected && styles.companyChipTextSelected]}>
                        {sc}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* 3. Fertilizer Company */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { fontSize: 13 * fontMultiplier }]}>
                {language === 'ur' ? '3. کھاد کی کمپنی (Fertilizer Company):' : '3. FERTILIZER COMPANY BRAND:'}
              </Text>
              <View style={styles.fertilizerList}>
                {FERTILIZER_COMPANIES.map((fc) => {
                  const isSelected = selectedFertilizerCompany === fc.name;
                  return (
                    <TouchableOpacity
                      key={fc.name}
                      onPress={() => setSelectedFertilizerCompany(fc.name)}
                      style={[styles.fertilizerCard, isSelected && styles.fertilizerCardSelected]}
                      activeOpacity={0.8}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fertilizerName, isSelected && styles.fertilizerNameSelected]}>
                          {fc.name}
                        </Text>
                        <Text style={styles.fertilizerBadge}>{fc.badge}</Text>
                      </View>
                      <View style={[styles.radioCircle, isSelected && styles.radioCircleSelected]}>
                        {isSelected && <View style={styles.radioDot} />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.inputSubLabel, { marginTop: 12 }]}>
                {language === 'ur' ? 'کھاد کی قسم / کیمسٹری (Fertilizer Type):' : 'Fertilizer Chemistry (for Exact Bag Calculation):'}
              </Text>
              <View style={styles.chipsRow}>
                {FERTILIZER_TYPES.map((ft) => {
                  const isSelected = selectedFertilizerType === ft.key;
                  return (
                    <TouchableOpacity
                      key={ft.key}
                      onPress={() => setSelectedFertilizerType(ft.key)}
                      style={[styles.methodChip, isSelected && styles.methodChipSelected]}
                      activeOpacity={0.8}>
                      <Text style={[styles.methodChipText, isSelected && styles.methodChipTextSelected]}>
                        {language === 'ur' ? ft.labelUr : ft.labelEn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* 3B. Soil Profile & Water Supply */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { fontSize: 13 * fontMultiplier }]}>
                {language === 'ur' ? '4. زمین کی قسم، زرخیزی اور پانی کا ذریعہ:' : '4. SOIL PROFILE & WATER SUPPLY:'}
              </Text>
              <Text style={styles.inputSubLabel}>
                {language === 'ur' ? 'زمین کی ساخت (Soil Texture)' : 'Soil Texture'}
              </Text>
              <View style={styles.chipsRow}>
                {SOIL_TEXTURES.map((tex) => {
                  const isSelected = selectedSoilTexture === tex.key;
                  return (
                    <TouchableOpacity
                      key={tex.key}
                      onPress={() => setSelectedSoilTexture(tex.key)}
                      style={[styles.companyChip, isSelected && styles.companyChipSelected]}
                      activeOpacity={0.8}>
                      <Text style={[styles.companyChipText, isSelected && styles.companyChipTextSelected]}>
                        {language === 'ur' ? tex.labelUr : tex.labelEn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.inputSubLabel, { marginTop: 10 }]}>
                {language === 'ur' ? 'زمین کی زرخیزی (Soil Fertility)' : 'Soil Fertility Tier'}
              </Text>
              <View style={styles.chipsRow}>
                {SOIL_FERTILITIES.map((sf) => {
                  const isSelected = selectedSoilFertility === sf.key;
                  return (
                    <TouchableOpacity
                      key={sf.key}
                      onPress={() => setSelectedSoilFertility(sf.key)}
                      style={[styles.methodChip, isSelected && styles.methodChipSelected]}
                      activeOpacity={0.8}>
                      <Text style={[styles.methodChipText, isSelected && styles.methodChipTextSelected]}>
                        {language === 'ur' ? sf.labelUr : sf.labelEn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingVertical: 6, paddingHorizontal: 10, backgroundColor: '#F8FAFC', borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0' }}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#0F172A' }}>
                    {language === 'ur' ? 'کلراٹھی / کھاری زمین (Saline Soil)' : 'Saline / Alkaline Soil'}
                  </Text>
                  <Text style={{ fontSize: 11, color: '#64748B' }}>
                    {language === 'ur' ? 'زنک سلفیٹ اور اضافی لیچنگ شامل کریں' : 'Adds Zinc Sulphate (6 kg/ac) & +15% leaching guidance'}
                  </Text>
                </View>
                <Switch
                  value={isSalineSoil}
                  onValueChange={setIsSalineSoil}
                  trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                  thumbColor={isSalineSoil ? '#16A34A' : '#F8FAFC'}
                />
              </View>

              <Text style={[styles.inputSubLabel, { marginTop: 10 }]}>
                {language === 'ur' ? 'آبپاشی کا ذریعہ (Water Source)' : 'Water Supply & Canal Turn'}
              </Text>
              <View style={styles.chipsRow}>
                {WATER_SOURCES.map((ws) => {
                  const isSelected = selectedWaterSource === ws.key;
                  return (
                    <TouchableOpacity
                      key={ws.key}
                      onPress={() => setSelectedWaterSource(ws.key)}
                      style={[styles.methodChip, isSelected && styles.methodChipSelected]}
                      activeOpacity={0.8}>
                      <Text style={[styles.methodChipText, isSelected && styles.methodChipTextSelected]}>
                        {language === 'ur' ? ws.labelUr : ws.labelEn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {selectedWaterSource === 'canal' && (
                <View style={{ marginTop: 8 }}>
                  <Text style={styles.inputSubLabel}>
                    {language === 'ur' ? 'وارابندی کا دن (اختیاری)' : 'Warabandi Turn Day (Optional)'}
                  </Text>
                  <View style={styles.chipsRow}>
                    {WEEKDAYS_SHORT.map((wd, idx) => {
                      const active = warabandiWeekday === idx;
                      return (
                        <TouchableOpacity
                          key={wd}
                          onPress={() => setWarabandiWeekday(active ? null : idx)}
                          style={[styles.companyChip, active && styles.companyChipSelected]}
                          activeOpacity={0.8}>
                          <Text style={[styles.companyChipText, active && styles.companyChipTextSelected]}>
                            {wd}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>

            {/* 5. Sowing Date & Method */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { fontSize: 13 * fontMultiplier }]}>
                {language === 'ur' ? '5. بوائی کی تاریخ اور طریقہ:' : '5. SOWING DATE & METHOD:'}
              </Text>
              <View style={styles.inlineInputs}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={styles.inputSubLabel}>{language === 'ur' ? 'تاریخِ بوائی' : 'Sowing Date'}</Text>
                  <TextInput
                    value={sowingDate}
                    onChangeText={setSowingDate}
                    placeholder="e.g. 02 Oct 2026"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                  {/* Quick Preset Buttons */}
                  <View style={styles.quickDateRow}>
                    <TouchableOpacity
                      onPress={() => setSowingDate(getTodayFormatted())}
                      style={[styles.quickDatePill, sowingDate === getTodayFormatted() && styles.quickDatePillActive]}
                      activeOpacity={0.7}>
                      <Text style={[styles.quickDateText, sowingDate === getTodayFormatted() && styles.quickDateTextActive]}>
                        {language === 'ur' ? 'آج' : 'Today'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setSowingDate(getDaysAgoFormatted(15))}
                      style={[styles.quickDatePill, sowingDate === getDaysAgoFormatted(15) && styles.quickDatePillActive]}
                      activeOpacity={0.7}>
                      <Text style={[styles.quickDateText, sowingDate === getDaysAgoFormatted(15) && styles.quickDateTextActive]}>
                        {language === 'ur' ? '15 دن قبل' : '15d ago'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setSowingDate(getDaysAgoFormatted(30))}
                      style={[styles.quickDatePill, sowingDate === getDaysAgoFormatted(30) && styles.quickDatePillActive]}
                      activeOpacity={0.7}>
                      <Text style={[styles.quickDateText, sowingDate === getDaysAgoFormatted(30) && styles.quickDateTextActive]}>
                        {language === 'ur' ? '30 دن قبل' : '30d ago'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputSubLabel}>{language === 'ur' ? 'ہدف پیداوار (من)' : 'Target Yield (Maunds/Ac)'}</Text>
                  <TextInput
                    value={targetYield}
                    onChangeText={(txt) => {
                      setTargetYield(txt);
                      if (validationError) setValidationError(null);
                    }}
                    keyboardType="numeric"
                    placeholder="55"
                    placeholderTextColor="#94A3B8"
                    style={[styles.textInput, validationError && (!targetYield.trim() || isNaN(parseFloat(targetYield))) && styles.textInputError]}
                  />
                </View>
              </View>

              <Text style={[styles.inputSubLabel, { marginTop: 10 }]}>
                {language === 'ur' ? 'کاشت کی تکنیک' : 'Sowing Technique'}
              </Text>
              <View style={styles.chipsRow}>
                {SOWING_METHODS.map((sm) => {
                  const isSelected = sowingMethod === sm.label;
                  return (
                    <TouchableOpacity
                      key={sm.id}
                      onPress={() => setSowingMethod(sm.label)}
                      style={[styles.methodChip, isSelected && styles.methodChipSelected]}
                      activeOpacity={0.8}>
                      <Text style={[styles.methodChipText, isSelected && styles.methodChipTextSelected]}>
                        {language === 'ur' ? sm.labelUrdu : sm.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </ScrollView>

          {validationError && (
            <View style={styles.validationBanner}>
              <Ionicons name="alert-circle" size={16} color="#DC2626" />
              <Text style={styles.validationBannerText}>{validationError}</Text>
            </View>
          )}

          {cycleError && (
            <View style={{ marginBottom: 6 }}>
              <BackendReachabilityBanner
                isUrdu={language === 'ur'}
                error={cycleError}
                onRetry={handleConfirm}
                style={{ marginHorizontal: 0 }}
              />
              <TouchableOpacity onPress={handleOfflineFallback} style={{ alignSelf: 'center', marginTop: 4 }}>
                <Text style={{ fontSize: 12, color: '#16A34A', fontWeight: '600' }}>
                  {language === 'ur' ? 'آف لائن موڈ میں جاری رکھیں' : 'Continue in Offline Mode'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
          {/* Bottom Actions */}
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={onClose}
              disabled={submitStatus === 'sending'}
              style={styles.cancelBtn}
              activeOpacity={0.7}>
              <Text style={styles.cancelBtnText}>{t.cancel}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleConfirm}
              disabled={submitStatus !== 'idle'}
              style={[styles.startBtn, submitStatus !== 'idle' && { opacity: 0.85 }]}
              activeOpacity={0.85}>
              {submitStatus === 'sending' ? (
                <>
                  <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={[styles.startBtnText, { fontSize: 14 * fontMultiplier }]}>
                    {language === 'ur' ? 'شروع ہو رہا ہے...' : 'Activating Cycle...'}
                  </Text>
                </>
              ) : submitStatus === 'success' ? (
                <>
                  <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={[styles.startBtnText, { fontSize: 14 * fontMultiplier }]}>
                    {language === 'ur' ? 'دورانیہ شروع ہو گیا!' : 'Cycle Activated!'}
                  </Text>
                </>
              ) : (
                <>
                  <Ionicons name="leaf" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={[styles.startBtnText, { fontSize: 14.5 * fontMultiplier }]}>
                    {language === 'ur' ? 'تصدیق کریں اور شروع کریں' : 'Confirm & Start Cycle'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 18,
    maxHeight: '90%',
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontWeight: '800',
    color: '#0F172A',
  },
  subtitle: {
    color: '#64748B',
    marginTop: 2,
    fontWeight: '500',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  infoBannerText: {
    flex: 1,
    marginLeft: 8,
    color: '#0369A1',
    lineHeight: 18,
    fontWeight: '500',
  },
  scrollArea: {
    flexShrink: 1,
  },
  section: {
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 14,
  },
  sectionTitle: {
    fontWeight: '700',
    color: '#334155',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  varietiesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  varietyCard: {
    width: '48.5%',
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderWidth: 1.5,
    borderRadius: 10,
    padding: 10,
  },
  varietyCardSelected: {
    borderColor: '#16A34A',
    backgroundColor: '#F0FDF4',
  },
  varietyCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  varietyName: {
    fontWeight: '700',
    fontSize: 13,
    color: '#1E293B',
  },
  varietyNameSelected: {
    color: '#15803D',
  },
  varietyNote: {
    fontSize: 11,
    color: '#64748B',
    lineHeight: 15,
  },
  customChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignSelf: 'flex-start',
  },
  customChipActive: {
    backgroundColor: '#DCFCE7',
  },
  customChipText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },
  customChipTextActive: {
    color: '#15803D',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  companyChip: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderWidth: 1,
  },
  companyChipSelected: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
  },
  companyChipText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '500',
  },
  companyChipTextSelected: {
    color: '#15803D',
    fontWeight: '700',
  },
  fertilizerList: {
    gap: 8,
  },
  fertilizerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderWidth: 1.5,
    borderRadius: 10,
  },
  fertilizerCardSelected: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
  },
  fertilizerName: {
    fontWeight: '700',
    fontSize: 13,
    color: '#1E293B',
  },
  fertilizerNameSelected: {
    color: '#15803D',
  },
  fertilizerBadge: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  radioCircleSelected: {
    borderColor: '#16A34A',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#16A34A',
  },
  inlineInputs: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  inputSubLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '600',
  },
  textInputError: {
    borderColor: '#EF4444',
    backgroundColor: '#FEF2F2',
  },
  validationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 8,
  },
  validationBannerText: {
    flex: 1,
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '600',
  },
  quickDateRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 6,
  },
  quickDatePill: {
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
    borderWidth: 1,
  },
  quickDatePillActive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  quickDateText: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '600',
  },
  quickDateTextActive: {
    color: '#15803D',
  },
  methodChip: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderWidth: 1,
  },
  methodChipSelected: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
  },
  methodChipText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '500',
  },
  methodChipTextSelected: {
    color: '#15803D',
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  startBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#16A34A',
  },
  startBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
