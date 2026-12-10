import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useApp, MapFieldItem } from '@/context/app-context';
import { STAGE_CONFIG, FontFamily, Colors, Spacing, Radius, PrimaryButtonShadow, MetricNumberStyle } from '@/constants/theme';
import { AccessibilityControls, AudioMiniPlayer } from '@/components/accessibility-bar';
import { StartCycleModal } from '@/components/start-cycle-modal';
import { RealLeafletMap } from '@/components/real-leaflet-map';
import { UserProfileModal } from '@/components/user-profile-modal';
import {
  useFieldsQuery,
  useCreateFieldMutation,
  useDeleteFieldMutation,
  confirmFieldDeletion,
} from '@/hooks/use-fields';
import { BackendReachabilityBanner } from '@/components/backend-reachability-banner';
import { logger } from '@/services/logger';
import { ActivityIndicator } from 'react-native';

const MAX_FIELD_ACRES = 5000;


export default function FarmMapScreen() {
  const params = useLocalSearchParams<{ selectedFieldId?: string }>();
  const { fields, setSelectedFieldId, mapFields, addNewField, removeField, t, language, fontMultiplier } = useApp();

  const [showLegend, setShowLegend] = useState(false);
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [selectedMapField, setSelectedMapField] = useState<MapFieldItem | null>(null);

  // Selected Community Owner Profile state
  const [selectedOwnerUserId, setSelectedOwnerUserId] = useState<string | null>(null);
  const [selectedOwnerInitialData, setSelectedOwnerInitialData] = useState<{ full_name: string; district?: string } | undefined>(undefined);

  // Add Field / Real Draw Boundary State
  const [isDrawModeOpen, setIsDrawModeOpen] = useState(false);
  const [selectedShape, setSelectedShape] = useState<'polygon' | 'rectangle' | 'square' | 'circle'>('polygon');
  const [fieldCodeInput, setFieldCodeInput] = useState('PK-FSD-05');
  const [fieldNameInput, setFieldNameInput] = useState('');
  const [acresInput, setAcresInput] = useState('3.8');
  const [soilTextureInput, setSoilTextureInput] = useState('Sandy Loam');
  const [drawnCoords, setDrawnCoords] = useState<[number, number][]>([]);
  const [clearTrigger, setClearTrigger] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const myFieldsQuery = useFieldsQuery(false);
  const fieldsQuery = useFieldsQuery(true);
  const createFieldMutation = useCreateFieldMutation();
  const deleteFieldMutation = useDeleteFieldMutation();
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'success'>('idle');
  const [saveError, setSaveError] = useState<Error | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [isFieldNameFocused, setIsFieldNameFocused] = useState(false);
  const isKeyboardOpen = keyboardHeight > 0;

  React.useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
      setIsFieldNameFocused(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const liveMapFields = React.useMemo<MapFieldItem[]>(() => {
    // Prefer full community+mine query; while loading, fall back to already-cached myFieldsQuery (which has real boundary_geojson!)
    const rawList =
      fieldsQuery.data && fieldsQuery.data.length > 0
        ? fieldsQuery.data
        : myFieldsQuery.data && myFieldsQuery.data.length > 0
          ? myFieldsQuery.data
          : [];

    if (rawList.length === 0) {
      return mapFields.filter((m) => m.isMine && !m.id.startsWith('field_0') && (m.coordinates?.length || 0) >= 3);
    }

    const mapped: MapFieldItem[] = [];
    rawList.forEach((f: any, idx: number) => {
      const fieldId = f.field_id || f.id;
      const contextField = fields.find((cf) => cf.id === fieldId);
      const localMapField = mapFields.find((mf) => mf.id === fieldId);

      let coords: [number, number][] = [];
      try {
        if (f.boundary_geojson?.type === 'Polygon' && f.boundary_geojson.coordinates?.[0]) {
          coords = f.boundary_geojson.coordinates[0].map((pt: [number, number]) => [pt[1], pt[0]]);
        }
      } catch (_) { }

      if (coords.length === 0 && localMapField?.coordinates && localMapField.coordinates.length >= 3) {
        coords = localMapField.coordinates;
      }

      // Never synthesize fake placeholder square blocks when real polygon coordinates are not yet available
      if (coords.length < 3) {
        return;
      }

      const isMine = f.is_mine !== undefined ? Boolean(f.is_mine) : true;
      const isCycleActive = Boolean(f.current_cycle_id || contextField?.cycleStatus === 'active');
      const stageIdx = contextField?.currentStageIndex ?? (f.current_stage_index || 0);
      const stageInfo = STAGE_CONFIG[stageIdx] || STAGE_CONFIG[0];
      const stageName = isCycleActive ? stageInfo.name : 'Fallow';
      const color = isCycleActive ? stageInfo.color : (isMine ? '#64748B' : '#2563EB');

      mapped.push({
        id: fieldId,
        code: f.field_code || contextField?.code || ("PK-FSD-0" + (idx + 1)),
        name: f.field_name || contextField?.displayName || ('Field ' + (idx + 1)),
        stageIndex: isCycleActive ? stageIdx : 0,
        stageName,
        variety: contextField?.wheatVariety || f.wheat_variety || 'Akbar-2019',
        yieldKgSqm: contextField?.yieldReturnKgSqm || 0.38,
        color,
        acres: f.area_acres || contextField?.areaAcres || 3.8,
        isMine,
        ownerName: f.owner_name,
        ownerDistrict: f.owner_district,
        ownerId: f.owner_id || f.user_id,
        ownerIsPublic: f.owner_is_public !== false,
        shapeType: (f.shape_type as any) || (contextField as any)?.shapeType || 'polygon',
        cycleStatus: isCycleActive ? 'active' : 'not_started',
        coordinates: coords,
      });
    });

    return mapped;
  }, [fieldsQuery.data, myFieldsQuery.data, fields, mapFields]);

  // Auto-focus field when navigated with route parameter (e.g. from UserProfileModal)
  React.useEffect(() => {
    if (params.selectedFieldId && liveMapFields.length > 0) {
      const match = liveMapFields.find((f) => f.id === params.selectedFieldId);
      if (match) {
        setSelectedMapField(match);
      }
    }
  }, [params.selectedFieldId, liveMapFields]);

  const handleSelectShape = (shape: 'polygon' | 'rectangle' | 'square' | 'circle') => {
    setSelectedShape(shape);
    setDrawnCoords([]);
    setAcresInput('3.8');
    setClearTrigger((prev) => prev + 1);
  };

  const handleClearDrawnArea = () => {
    setDrawnCoords([]);
    setAcresInput('3.8');
    setClearTrigger((prev) => prev + 1);
  };

  // Map layer controls: Satellite (Esri) vs Cadastral (OSM standard) — ZERO API KEYS
  const [mapType, setMapType] = useState<'satellite' | 'cadastral'>('satellite');

  // Start Crop Cycle Modal State
  const [isStartCycleOpen, setIsStartCycleOpen] = useState(false);

  // Compute dynamic filter options based on actual field stages present
  const filterOptions = React.useMemo(() => {
    const myCount = liveMapFields.filter((f) => f.isMine).length;
    const commCount = liveMapFields.filter((f) => !f.isMine).length;

    const list: { id: string; labelEn: string; labelUr: string; count: number; color?: string }[] = [
      { id: 'all', labelEn: 'All Plots', labelUr: 'تمام رقبے', count: liveMapFields.length },
      { id: 'mine', labelEn: 'My Plots', labelUr: 'میرے رقبے', count: myCount, color: '#16A34A' },
    ];

    if (commCount > 0) {
      list.push({
        id: 'community',
        labelEn: 'Community Plots',
        labelUr: 'دیگر کسانوں کے رقبے',
        count: commCount,
        color: '#2563EB',
      });
    }

    const fallowFields = liveMapFields.filter((f) => f.cycleStatus === 'not_started');
    if (fallowFields.length > 0) {
      list.push({
        id: 'fallow',
        labelEn: 'Fallow / Ready',
        labelUr: 'تیار زمین',
        count: fallowFields.length,
        color: '#64748B',
      });
    }

    const stagesSeen = new Set<string>();
    liveMapFields.forEach((f) => {
      if (f.cycleStatus === 'active' && f.stageName && f.stageName !== 'Fallow') {
        stagesSeen.add(f.stageName);
      }
    });

    stagesSeen.forEach((stName) => {
      const count = liveMapFields.filter((f) => f.stageName === stName).length;
      const stageObj = STAGE_CONFIG.find((s) => s.name.toLowerCase() === stName.toLowerCase());
      list.push({
        id: stName.toLowerCase(),
        labelEn: `${stName} Stage`,
        labelUr: stageObj ? ((t as any)[`stage${stageObj.index}Name`] || stName) : stName,
        count,
        color: stageObj?.color || '#16A34A',
      });
    });

    return list;
  }, [liveMapFields, t]);

  const filteredFields = React.useMemo(() => {
    if (activeFilter === 'all') return liveMapFields;
    if (activeFilter === 'mine') return liveMapFields.filter((f) => f.isMine);
    if (activeFilter === 'community') return liveMapFields.filter((f) => !f.isMine);
    if (activeFilter === 'fallow') return liveMapFields.filter((f) => f.cycleStatus === 'not_started');
    return liveMapFields.filter((f) => f.stageName.toLowerCase() === activeFilter.toLowerCase());
  }, [liveMapFields, activeFilter]);

  const handleSelectField = (fieldId: string) => {
    const f = liveMapFields.find((item) => item.id === fieldId);
    if (f) {
      setSelectedMapField(f);
      if (f.isMine) {
        setSelectedFieldId(f.id);
      }
    }
  };

  const handleDeleteMapField = () => {
    if (!selectedMapField || !selectedMapField.isMine || deleteFieldMutation.isPending) return;
    const target = selectedMapField;
    confirmFieldDeletion(target.name, language === 'ur', async () => {
      // Dismiss bottom card immediately while optimistic cache update removes the polygon from the map
      setSelectedMapField(null);
      try {
        await deleteFieldMutation.mutateAsync(target.id);
        removeField(target.id);
        setToastMessage(
          language === 'ur'
            ? `${target.name} حذف کر دیا گیا ہے!`
            : `Field "${target.name}" deleted.`
        );
        setTimeout(() => setToastMessage(null), 3500);
      } catch (err: any) {
        setSelectedMapField(target);
        Alert.alert(
          language === 'ur' ? 'حذف کرنے میں خرابی' : 'Delete Failed',
          err?.message || 'Unable to delete field. Please try again.'
        );
      }
    });
  };

  const handleBoundaryUpdated = (data: { acres: number; areaSqm: number; coords: [number, number][] }) => {
    if (data.acres > 0) {
      setAcresInput(data.acres.toString());
    }
    setDrawnCoords(data.coords);
  };

  const parsedAcres = parseFloat(acresInput) || 0;
  const isAreaTooLarge = drawnCoords.length >= 3 && parsedAcres > MAX_FIELD_ACRES;

  const handleSaveDrawnField = async () => {
    if (drawnCoords.length < 3) {
      Alert.alert(
        language === 'ur' ? 'باؤنڈری نامکمل ہے' : 'Incomplete Boundary',
        language === 'ur'
          ? 'براہ کرم نقشے پر باؤنڈری کے کم از کم 3 کونے منتخب کریں۔'
          : 'Please tap on the satellite map to place at least 3 corner boundary points.'
      );
      return;
    }

    const acresNum = parseFloat(acresInput) || 3.8;
    if (acresNum <= 0 || acresNum > MAX_FIELD_ACRES) {
      Alert.alert(
        language === 'ur' ? 'رقبہ بہت زیادہ ہے' : 'Field Area Too Large',
        language === 'ur'
          ? `منتخب کردہ رقبہ (${acresNum.toLocaleString()} ایکڑ) زیادہ سے زیادہ حد ${MAX_FIELD_ACRES.toLocaleString()} ایکڑ سے زیادہ ہے۔ براہ کرم صاف کریں دبا کر چھوٹا کھیت منتخب کریں۔`
          : `Selected area (${acresNum.toLocaleString()} acres) exceeds the ${MAX_FIELD_ACRES.toLocaleString()}-acre maximum limit. Tap Clear and demarcate a smaller farm parcel.`
      );
      return;
    }
    const ring = drawnCoords.map(([lat, lng]) => [lng, lat]);
    ring.push([drawnCoords[0][1], drawnCoords[0][0]]);

    const boundary_geojson = {
      type: 'Polygon',
      coordinates: [ring],
    };

    setSaveStatus('saving');
    setSaveError(null);

    try {
      const createdField = await createFieldMutation.mutateAsync({
        field_name: fieldNameInput.trim() || 'Wheat Parcel',
        shape_type: selectedShape,
        area_acres: acresNum,
        boundary_geojson,
        soil_texture: soilTextureInput,
      });

      addNewField({
        id: createdField.field_id,
        code: createdField?.field_code || 'PK-FSD-01',
        displayName: fieldNameInput.trim() || 'Wheat Parcel',
        areaAcres: acresNum,
        shapeType: selectedShape,
        soilTexture: soilTextureInput,
        coordinates: drawnCoords,
      });

      const savedName = fieldNameInput.trim() || 'Wheat Parcel';
      setDrawnCoords([]);
      setClearTrigger((prev) => prev + 1);
      setFieldNameInput('');
      setSaveStatus('idle');
      setIsDrawModeOpen(false);
      setToastMessage(
        language === 'ur'
          ? `${savedName} محفوظ ہو گیا ہے!`
          : `Field ${savedName} saved successfully!`
      );
      setTimeout(() => setToastMessage(null), 3500);
    } catch (err: any) {
      logger.warn('Failed to save field to backend:', err.message);
      setSaveError(err);
      setSaveStatus('idle');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* ─── Top Control Header ─── */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.brandRow}>
            <View style={styles.logoCircle}>
              <MaterialCommunityIcons name="map-marker-radius" size={18} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[styles.screenTitle, { fontSize: 15 * fontMultiplier }]}>
                {language === 'ur' ? 'کھیت کا نقشہ اور سیٹلائٹ' : 'Farm Map & Satellite'}
              </Text>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[styles.screenSubtitle, { fontSize: 10.5 * fontMultiplier }]}>
                {language === 'ur' ? '📍 حقیقی سیٹلائٹ و کیڈسٹرل نقشہ' : '📍 Satellite & Cadastral GIS'}
              </Text>
            </View>
          </View>
          <AccessibilityControls />
        </View>

        {/* Layer Switcher & Add Field Action Row */}
        <View style={styles.controlsRow}>
          {/* Map Layer Switcher: Satellite (Esri) vs Cadastral (OSM) — ZERO API KEYS */}
          <View style={styles.layerSwitcher}>
            <TouchableOpacity
              onPress={() => setMapType('satellite')}
              style={[styles.layerBtn, mapType === 'satellite' && styles.layerBtnActive]}
              activeOpacity={0.8}>
              <Ionicons
                name="earth"
                size={13}
                color={mapType === 'satellite' ? '#16A34A' : '#64748B'}
                style={{ marginRight: 4 }}
              />
              <Text style={[styles.layerBtnText, mapType === 'satellite' && styles.layerBtnTextActive]}>
                Satellite (Esri)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setMapType('cadastral')}
              style={[styles.layerBtn, mapType === 'cadastral' && styles.layerBtnActive]}
              activeOpacity={0.8}>
              <Ionicons
                name="map"
                size={13}
                color={mapType === 'cadastral' ? '#16A34A' : '#64748B'}
                style={{ marginRight: 4 }}
              />
              <Text style={[styles.layerBtnText, mapType === 'cadastral' && styles.layerBtnTextActive]}>
                Cadastral (OSM)
              </Text>
            </TouchableOpacity>
          </View>

          {/* Add Field Action Button */}
          <TouchableOpacity
            onPress={() => setIsDrawModeOpen(true)}
            style={styles.addFieldBtn}
            activeOpacity={0.85}>
            <Ionicons name="add-circle" size={16} color="#FFFFFF" style={{ marginRight: 4 }} />
            <Text style={styles.addFieldBtnText}>
              {language === 'ur' ? '+ نیا کھیت' : '+ Add Field'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Dynamic Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterPillsRow}>
          {filterOptions.map((opt) => {
            const isActive = activeFilter === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                onPress={() => setActiveFilter(opt.id)}
                style={[styles.filterPill, isActive && styles.filterPillActive]}
                activeOpacity={0.75}>
                {opt.color && (
                  <View style={[styles.filterDot, { backgroundColor: opt.color }]} />
                )}
                <Text style={[styles.filterPillText, isActive && styles.filterPillTextActive]}>
                  {language === 'ur' ? opt.labelUr : opt.labelEn} ({opt.count})
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* ─── REAL LEAFLET MAP CANVAS (Mustafa Town, Lahore) ─── */}
      <View
        style={styles.mapContainer}
        pointerEvents={isDrawModeOpen && (isKeyboardOpen || isFieldNameFocused) ? 'none' : 'auto'}>
        <RealLeafletMap
          fields={filteredFields}
          selectedFieldId={selectedMapField ? selectedMapField.id : ""}
          onSelectField={handleSelectField}
          mapType={mapType}
          isDrawMode={isDrawModeOpen}
          drawShape={selectedShape}
          clearTrigger={clearTrigger}
          onBoundaryUpdated={handleBoundaryUpdated}
          language={language}
        />

        {/* Floating Toast Notification */}
        {toastMessage && (
          <View style={styles.toastBanner}>
            <Ionicons name="checkmark-circle" size={18} color="#22C55E" style={{ marginRight: 6 }} />
            <Text style={styles.toastText}>{toastMessage}</Text>
          </View>
        )}

        {/* Active Draw / Add Field Overlay on Top of Map */}
        {isDrawModeOpen && (
          <View style={styles.drawingTopBar}>
            <View style={styles.drawingTopMain}>
              <View style={styles.drawingTopLeft}>
                <View style={styles.drawingLiveDot} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.drawingTopTitle}>
                    {drawnCoords.length >= 2
                      ? `${acresInput} Acres · ${selectedShape.toUpperCase()}`
                      : (selectedShape === 'polygon'
                        ? (language === 'ur' ? 'نقشے پر باؤنڈری کے کونے ٹیپ کریں' : 'Tap on Satellite Map to Drop Corners')
                        : selectedShape === 'rectangle'
                          ? (language === 'ur' ? 'مستطیل کے لیے 2 مخالف کونے منتخب کریں' : 'Tap 2 Opposite Corners for Rectangle')
                          : selectedShape === 'square'
                            ? (language === 'ur' ? 'مربع کے لیے 2 کونے منتخب کریں' : 'Tap 2 Corners to Form Square Parcel')
                            : (language === 'ur' ? 'مرکز اور پھر کنارہ منتخب کریں' : 'Tap Center, Then Edge for Pivot Circle'))}
                  </Text>
                  <Text style={styles.drawingTopSub}>
                    {drawnCoords.length >= 2
                      ? `Area: ${((parseFloat(acresInput) || 3.8) * 4046.86).toLocaleString()} m²`
                      : (language === 'ur' ? 'شکل تبدیل کرنے کے لیے نیچے بٹن دبائیں' : 'Choose Polygon, Rectangle, Square, or Circle')}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setIsDrawModeOpen(false)}
                style={styles.closeDrawBtn}
                activeOpacity={0.7}>
                <Ionicons name="close" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Quick Shape Selector in Top Bar */}
            <View style={styles.topShapeChipsRow}>
              {[
                { key: 'polygon', label: 'Polygon', icon: 'vector-polygon' },
                { key: 'rectangle', label: 'Rectangle', icon: 'vector-rectangle' },
                { key: 'square', label: 'Square', icon: 'vector-square' },
                { key: 'circle', label: 'Circle', icon: 'circle-outline' },
              ].map((s) => {
                const active = selectedShape === s.key;
                return (
                  <TouchableOpacity
                    key={s.key}
                    onPress={() => handleSelectShape(s.key as any)}
                    style={[styles.topShapeChip, active && styles.topShapeChipActive]}
                    activeOpacity={0.8}>
                    <MaterialCommunityIcons
                      name={s.icon as any}
                      size={12}
                      color={active ? '#FFFFFF' : '#86EFAC'}
                      style={{ marginRight: 3 }}
                    />
                    <Text style={[styles.topShapeChipText, active && styles.topShapeChipTextActive]}>
                      {s.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              <TouchableOpacity
                onPress={handleClearDrawnArea}
                style={styles.clearShapeChip}
                activeOpacity={0.8}>
                <Ionicons
                  name="trash-outline"
                  size={12}
                  color="#FCA5A5"
                  style={{ marginRight: 3 }}
                />
                <Text style={styles.clearShapeChipText}>
                  {language === 'ur' ? 'صاف کریں' : 'Clear'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Collapsible Stage Legend Overlay */}
        {!isDrawModeOpen && (
          <TouchableOpacity
            onPress={() => setShowLegend(!showLegend)}
            style={styles.legend}
            activeOpacity={0.85}>
            <View style={styles.legendTitleRow}>
              <Ionicons name="layers-outline" size={13} color="#16A34A" style={{ marginRight: 4 }} />
              <Text style={styles.legendTitle}>{showLegend ? t.growthStages : 'Legend'}</Text>
              <Ionicons name={showLegend ? 'chevron-up' : 'chevron-down'} size={12} color="#64748B" style={{ marginLeft: 4 }} />
            </View>
            {showLegend && (
              <View style={styles.legendList}>
                {STAGE_CONFIG.map((s) => (
                  <View key={s.key} style={styles.legendRow}>
                    <View style={[styles.legendDot, { backgroundColor: s.color }]} />
                    <Text style={styles.legendText}>
                      {language === 'ur' ? `مرحلہ ${s.index + 1}` : s.name}
                    </Text>
                  </View>
                ))}
                <View style={styles.legendRow}>
                  <View style={[styles.legendDot, { backgroundColor: '#64748B' }]} />
                  <Text style={styles.legendText}>
                    {language === 'ur' ? 'تیار زمین' : 'Fallow / Ready'}
                  </Text>
                </View>
              </View>
            )}
          </TouchableOpacity>
        )}
        {/* Thumb-Zone Floating + Demarcate Field Pill FAB */}
        {!isDrawModeOpen && !selectedMapField && (
          <TouchableOpacity
            onPress={() => setIsDrawModeOpen(true)}
            style={styles.thumbZoneMapFab}
            activeOpacity={0.85}>
            <Ionicons name="add-circle" size={20} color="#FFFFFF" />
            <Text style={styles.thumbZoneMapFabText}>
              {language === 'ur' ? 'نیا کھیت بنائیں' : 'Demarcate Field'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
      {isDrawModeOpen ? (
        /* ─── Add Field Bottom Setup Sheet (Map remains visible above) ─── */
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 80 : 0}
          style={[
            styles.keyboardAvoidingWrap,
            Platform.OS === 'android' && keyboardHeight > 0
              ? { marginBottom: Math.max(0, keyboardHeight - 56) }
              : null,
          ]}>
          <View style={styles.addFieldBottomPanel}>
            <View style={styles.bottomCardHandle} />

            <View style={styles.addFieldHeaderRow}>
              <View>
                <Text style={[styles.addFieldTitle, { fontSize: 16 * fontMultiplier }]}>
                  {language === 'ur' ? 'نیا کھیت محفوظ کریں' : 'Configure New Field'}
                </Text>
                <Text style={styles.addFieldSub}>
                  {language === 'ur' ? 'نقشے پر مطلوبہ باؤنڈری تیار ہے' : 'Boundary placed on satellite view'}
                </Text>
              </View>
              <View style={[styles.acresLiveBadge, isAreaTooLarge && styles.acresLiveBadgeError]}>
                <Text style={[styles.acresLiveText, isAreaTooLarge && styles.acresLiveTextError]}>
                  {acresInput} Ac
                </Text>
              </View>
            </View>


            {/* Field Name Input (Field Code is automatically assigned by backend) */}
            <View style={styles.fieldNameInputGroup}>
              <Text style={styles.miniLabel}>
                {language === 'ur' ? 'کھیت کا نام / لوکیشن' : 'Field Name / Location'}
              </Text>
              <TextInput
                value={fieldNameInput}
                onChangeText={setFieldNameInput}
                onFocus={() => setIsFieldNameFocused(true)}
                onBlur={() => setIsFieldNameFocused(false)}
                placeholder={language === 'ur' ? 'کھیت کا نام درج کریں (مثال: نہر والا رقبہ)' : 'Enter field name (e.g. Canal Block West)'}
                placeholderTextColor="#94A3B8"
                style={styles.miniTextInput}
              />
            </View>

            {/* Soil Texture Selection */}
            <View style={styles.soilTextureRow}>
              <Text style={styles.miniLabel}>
                {language === 'ur' ? 'زمین کی بناوٹ:' : 'Soil Texture:'}
              </Text>
              <View style={styles.soilChipsGroup}>
                {[
                  { key: 'Sandy Loam', labelEn: 'Sandy Loam', labelUr: 'ریتلی مٹی' },
                  { key: 'Clay Loam', labelEn: 'Clay Loam', labelUr: 'چکنی مٹی' },
                  { key: 'Silt Loam', labelEn: 'Silt Loam', labelUr: 'بھل مٹی' },
                ].map((st) => (
                  <TouchableOpacity
                    key={st.key}
                    onPress={() => setSoilTextureInput(st.key)}
                    style={[styles.soilChip, soilTextureInput === st.key && styles.soilChipActive]}>
                    <Text style={[styles.soilChipText, soilTextureInput === st.key && styles.soilChipTextActive]}>
                      {language === 'ur' ? st.labelUr : st.labelEn}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {isAreaTooLarge && (
              <View style={styles.areaErrorBanner}>
                <Ionicons name="alert-circle" size={16} color="#EF4444" style={{ marginRight: 6, marginTop: 1 }} />
                <Text style={styles.areaErrorText}>
                  {language === 'ur'
                    ? `منتخب کردہ رقبہ (${parsedAcres.toLocaleString()} ایکڑ) ${MAX_FIELD_ACRES.toLocaleString()} ایکڑ کی حد سے زیادہ ہے۔ براہ کرم "صاف کریں" دبا کر چھوٹا رقبہ منتخب کریں۔`
                    : `Selected area (${parsedAcres.toLocaleString()} ac) exceeds the ${MAX_FIELD_ACRES.toLocaleString()} ac limit. Tap Clear and draw a smaller farm parcel.`}
                </Text>
              </View>
            )}

            {saveError && (
              <BackendReachabilityBanner
                isUrdu={language === 'ur'}
                error={saveError}
                onRetry={handleSaveDrawnField}
                style={{ marginHorizontal: 0, marginBottom: 8 }}
              />
            )}
            {/* Action Buttons */}
            <View style={styles.addFieldActionsRow}>
              <TouchableOpacity
                onPress={() => setIsDrawModeOpen(false)}
                style={styles.cancelFieldBtn}
                activeOpacity={0.7}>
                <Text style={styles.cancelFieldBtnText}>{t.cancel}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSaveDrawnField}
                disabled={saveStatus !== 'idle' || isAreaTooLarge}
                style={[styles.saveFieldBtn, (saveStatus !== 'idle' || isAreaTooLarge) && styles.saveFieldBtnDisabled]}
                activeOpacity={0.85}>
                {saveStatus === 'saving' ? (
                  <>
                    <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 6 }} />
                    <Text style={[styles.saveFieldBtnText, { fontSize: 14 * fontMultiplier }]}>
                      {language === 'ur' ? 'محفوظ ہو رہا ہے...' : 'Saving Field...'}
                    </Text>
                  </>
                ) : saveStatus === 'success' ? (
                  <>
                    <Ionicons name="sparkles" size={17} color="#FFFFFF" style={{ marginRight: 6 }} />
                    <Text style={[styles.saveFieldBtnText, { fontSize: 14 * fontMultiplier }]}>
                      {language === 'ur' ? 'محفوظ ہو گیا!' : 'Field Saved!'}
                    </Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={17} color="#FFFFFF" style={{ marginRight: 6 }} />
                    <Text style={[styles.saveFieldBtnText, { fontSize: 14 * fontMultiplier }]}>
                      {language === 'ur' ? 'کھیت محفوظ کریں' : 'Save Field to Map'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      ) : selectedMapField ? (
        /* ─── Standard Selected Field Bottom Card (Shown only when a field is selected) ─── */
        <View style={styles.bottomCard}>
          <TouchableOpacity
            style={styles.closeCardBtn}
            onPress={() => setSelectedMapField(null)}
            activeOpacity={0.7}>
            <Ionicons name="close" size={18} color="#64748B" />
          </TouchableOpacity>
          <View style={styles.bottomCardHandle} />
          {/* Accent bar */}
          <View style={[styles.bottomAccent, { backgroundColor: selectedMapField.cycleStatus === 'not_started' ? '#64748B' : selectedMapField.color }]} />

          <View style={styles.cardTop}>
            <View style={{ flex: 1 }}>
              <View style={styles.codeRow}>
                <Text style={[styles.cardCode, { fontSize: 17 * fontMultiplier }]}>
                  {selectedMapField.code}
                </Text>
                {selectedMapField.isMine ? (
                  <View style={styles.mineTag}>
                    <Text style={styles.mineTagText}>{t.myFieldTag}</Text>
                  </View>
                ) : (
                  <View style={styles.neighborTag}>
                    <Text style={styles.neighborTagText}>{t.nearbyPlotTag}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.cardName}>
                {selectedMapField.name} · {selectedMapField.acres} Acres
              </Text>
            </View>

            <View style={[styles.stageTag, { backgroundColor: selectedMapField.cycleStatus === 'not_started' ? '#64748B' : selectedMapField.color }]}>
              <Text style={styles.stageTagText}>
                {selectedMapField.cycleStatus === 'not_started'
                  ? (language === 'ur' ? 'فصل شروع نہیں' : 'Not Started')
                  : selectedMapField.stageName}
              </Text>
            </View>
          </View>

          {!selectedMapField.isMine ? (
            <View style={styles.communityPlotCard}>
              {/* Owner Info Row */}
              <View style={styles.plotOwnerRow}>
                <View style={styles.plotOwnerAvatar}>
                  <Text style={styles.avatarInitials}>
                    {(selectedMapField.ownerName || 'F').charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.plotOwnerName}>
                    {selectedMapField.ownerName || (language === 'ur' ? 'ہمسایہ کسان' : 'Neighbor Farmer')}
                  </Text>
                  <Text style={styles.plotOwnerDistrict}>
                    📍 {selectedMapField.ownerDistrict || 'Punjab, Pakistan'} · {language === 'ur' ? 'تصدیق شدہ کسان' : 'Verified Farmer'}
                  </Text>
                </View>
              </View>

              {/* Crop & Agronomic Overview */}
              <View style={styles.statsRow}>
                <View style={styles.statCol}>
                  <Ionicons name="resize-outline" size={14} color={Colors.light.textMuted} style={{ marginBottom: 2 }} />
                  <Text style={styles.statLabel}>{t.area}</Text>
                  <Text style={styles.statValue}>{selectedMapField.acres} Ac</Text>
                </View>
                <View style={styles.statCol}>
                  <MaterialCommunityIcons name="sprout" size={14} color={Colors.light.primary} style={{ marginBottom: 2 }} />
                  <Text style={styles.statLabel}>{language === 'ur' ? 'ورائٹی' : 'Variety'}</Text>
                  <Text style={[styles.statValue, { color: Colors.light.primary }]}>
                    {selectedMapField.variety || 'Akbar-2019'}
                  </Text>
                </View>
                <View style={styles.statCol}>
                  <Ionicons name="calendar-outline" size={14} color="#D97706" style={{ marginBottom: 2 }} />
                  <Text style={styles.statLabel}>{language === 'ur' ? 'مرحلہ' : 'Stage'}</Text>
                  <Text style={styles.statValue}>{selectedMapField.stageName}</Text>
                </View>
              </View>

              {/* Primary Action: View Full Field History & Cycle Details (if owner's profile is Public) */}
              {selectedMapField.ownerIsPublic !== false ? (
                <TouchableOpacity
                  onPress={() => {
                    router.push({
                      pathname: '/field-profile',
                      params: {
                        fieldId: selectedMapField.id,
                        readOnly: '1',
                        ownerName: selectedMapField.ownerName || '',
                        ownerDistrict: selectedMapField.ownerDistrict || '',
                      },
                    } as any);
                  }}
                  style={[styles.inspectBtn, { backgroundColor: '#0F172A', marginBottom: 8 }]}
                  activeOpacity={0.85}>
                  <Ionicons name="document-text-outline" size={17} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={[styles.inspectBtnText, { fontSize: 13.5 * fontMultiplier }]}>
                    {language === 'ur' ? 'کھیت کا ریکارڈ اور تفصیل دیکھیں' : 'View Field History & Details'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    backgroundColor: '#F1F5F9',
                    borderWidth: 1,
                    borderColor: '#E2E8F0',
                    borderRadius: Radius.md,
                    paddingVertical: 10,
                    paddingHorizontal: 12,
                    marginBottom: 8,
                  }}>
                  <Ionicons name="lock-closed-outline" size={15} color="#64748B" />
                  <Text
                    style={{
                      fontFamily: FontFamily.semiBold,
                      fontSize: 12,
                      color: '#475569',
                    }}>
                    {language === 'ur'
                      ? 'نجی پروفائل · مالک نے کھیت کی تاریخ پوشیدہ رکھی ہے'
                      : 'Private Profile · Field history hidden by owner'}
                  </Text>
                </View>
              )}

              {/* Secondary Action Buttons: View Farmer Profile & Chat */}
              <View style={styles.selectedFieldActionsRow}>
                <TouchableOpacity
                  onPress={() => {
                    if (selectedMapField.ownerId) {
                      setSelectedOwnerUserId(selectedMapField.ownerId);
                      setSelectedOwnerInitialData({
                        full_name: selectedMapField.ownerName || 'Farmer',
                        district: selectedMapField.ownerDistrict,
                      });
                    }
                  }}
                  style={[styles.inspectBtn, { flex: 1, backgroundColor: '#2563EB' }]}
                  activeOpacity={0.85}>
                  <Ionicons name="person-circle-outline" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={[styles.inspectBtnText, { fontSize: 13.5 * fontMultiplier }]}>
                    {language === 'ur' ? 'کسان پروفائل دیکھیں' : 'View Farmer Profile'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    router.push({
                      pathname: '/(tabs)/community',
                      params: {
                        subTab: 'messages',
                        recipientId: selectedMapField.ownerId,
                        recipientName: selectedMapField.ownerName || 'Farmer',
                      },
                    } as any);
                  }}
                  style={[styles.startCycleMainBtn, { flex: 1, backgroundColor: '#16A34A' }]}
                  activeOpacity={0.85}>
                  <Ionicons name="chatbubble-ellipses" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={[styles.startCycleMainBtnText, { fontSize: 13.5 * fontMultiplier }]}>
                    {language === 'ur' ? 'رابطہ / چیٹ' : 'Chat with Farmer'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : selectedMapField.cycleStatus === 'not_started' ? (
            <View style={styles.unstartedCycleBox}>
              <View style={styles.unstartedBanner}>
                <Ionicons name="time-outline" size={16} color="#B45309" style={{ marginTop: 1 }} />
                <Text style={styles.unstartedBannerText}>
                  {language === 'ur' ? 'کھیت کی باؤنڈری درج ہو چکی ہے۔ بیج اور کھاد منتخب کر کے فصل شروع کریں۔' : 'Boundary registered. Choose variant & fertilizer to start crop tracking.'}
                </Text>
              </View>

              <View style={styles.selectedFieldActionsRow}>
                <TouchableOpacity
                  onPress={() => setIsStartCycleOpen(true)}
                  style={[styles.startCycleMainBtn, { flex: 1 }]}
                  activeOpacity={0.85}>
                  <MaterialCommunityIcons name="sprout" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={[styles.startCycleMainBtnText, { fontSize: 15 * fontMultiplier }]}>
                    {language === 'ur' ? 'فصل شروع کریں' : 'Start Crop Cycle'}
                  </Text>
                </TouchableOpacity>
                {selectedMapField.isMine && (
                  <TouchableOpacity
                    onPress={handleDeleteMapField}
                    disabled={deleteFieldMutation.isPending}
                    style={styles.deleteFieldIconBtn}
                    activeOpacity={0.8}
                    accessibilityLabel="Delete Field">
                    {deleteFieldMutation.isPending ? (
                      <ActivityIndicator size="small" color="#DC2626" />
                    ) : (
                      <Ionicons name="trash-outline" size={20} color="#DC2626" />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : (
            <>
              {/* Stats Row with Values Above Labels */}
              <View style={styles.statsRow}>
                <View style={styles.statCol}>
                  <Ionicons name="resize-outline" size={14} color={Colors.light.textMuted} style={{ marginBottom: 4 }} />
                  <Text style={styles.statValue}>{selectedMapField.acres} Ac</Text>
                  <Text style={styles.statLabel}>{t.area}</Text>
                </View>
                <View style={styles.statCol}>
                  <Ionicons name="analytics-outline" size={14} color={Colors.light.primary} style={{ marginBottom: 4 }} />
                  <Text style={[styles.statValue, { color: Colors.light.primary }]}>{selectedMapField.yieldKgSqm} kg/m²</Text>
                  <Text style={styles.statLabel}>{t.yieldEfficiency}</Text>
                </View>
                <View style={styles.statCol}>
                  <Ionicons name="trophy-outline" size={14} color="#D97706" style={{ marginBottom: 4 }} />
                  <Text style={styles.statValue}>{(selectedMapField.yieldKgSqm * 100).toFixed(0)} M</Text>
                  <Text style={styles.statLabel}>{t.yieldPerAcre}</Text>
                </View>
              </View>

              <View style={styles.selectedFieldActionsRow}>
                <TouchableOpacity
                  onPress={() => router.push('/field-profile')}
                  style={[styles.inspectBtn, { flex: 1 }]}
                  activeOpacity={0.85}>
                  <Text style={[styles.inspectBtnText, { fontSize: 14 * fontMultiplier }]}>{t.viewFullProfile}</Text>
                  <Ionicons name="arrow-forward" size={16} color="#FFFFFF" style={{ marginLeft: 6 }} />
                </TouchableOpacity>
                {selectedMapField.isMine && (
                  <TouchableOpacity
                    onPress={handleDeleteMapField}
                    disabled={deleteFieldMutation.isPending}
                    style={styles.deleteFieldIconBtn}
                    activeOpacity={0.8}
                    accessibilityLabel="Delete Field">
                    {deleteFieldMutation.isPending ? (
                      <ActivityIndicator size="small" color="#DC2626" />
                    ) : (
                      <Ionicons name="trash-outline" size={20} color="#DC2626" />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </View>
      ) : null}

      {/* Floating Audio Player */}
      <AudioMiniPlayer />

      {/* Start Crop Cycle Modal */}
      {isStartCycleOpen && (
        <StartCycleModal
          visible={isStartCycleOpen}
          field={selectedMapField}
          onClose={() => setIsStartCycleOpen(false)}
          onSuccess={(code) => {
            setToastMessage(
              language === 'ur'
                ? `${code} کے لیے فصل کا دورانیہ کامیابی سے شروع ہو گیا ہے!`
                : `Crop cycle successfully started for ${code}!`
            );
            setTimeout(() => setToastMessage(null), 3500);
          }}
        />
      )}

      {/* Community Farmer Public Profile Modal */}
      <UserProfileModal
        visible={!!selectedOwnerUserId}
        userId={selectedOwnerUserId}
        initialData={selectedOwnerInitialData}
        onClose={() => {
          setSelectedOwnerUserId(null);
          setSelectedOwnerInitialData(undefined);
        }}
        onStartChat={(uid, uname) => {
          setSelectedOwnerUserId(null);
          router.push({
            pathname: '/(tabs)/community',
            params: {
              subTab: 'messages',
              recipientId: uid,
              recipientName: uname,
            },
          } as any);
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

  // ─── Header ───────────────────────────────
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  logoCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  screenSubtitle: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 1,
  },

  // Controls Row (Layer Switcher & Add Field Btn)
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
    gap: 8,
  },
  layerSwitcher: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: Radius.sm,
    padding: 3,
    gap: 2,
    flex: 1,
  },
  layerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: Radius.sm - 2,
  },
  layerBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  layerBtnText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#64748B',
  },
  layerBtnTextActive: {
    color: '#15803D',
    fontFamily: FontFamily.bold,
  },
  addFieldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16A34A',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.sm,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  addFieldBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },

  // Filter Pills Row
  filterPillsRow: {
    gap: 6,
    paddingBottom: 2,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterPillActive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  filterPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#64748B',
  },
  filterPillTextActive: {
    color: '#15803D',
    fontFamily: FontFamily.bold,
  },
  filterDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 4,
  },

  // ─── Real Map Canvas ───────────────────────
  mapContainer: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#0F172A',
  },
  thumbZoneMapFab: {
    position: 'absolute',
    bottom: 20,
    right: 16,
    zIndex: 90,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: Radius.full,
    ...PrimaryButtonShadow,
  },
  thumbZoneMapFabText: {
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  toastBanner: {
    position: 'absolute',
    top: 14,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.md,
    zIndex: 100,
    borderWidth: 1,
    borderColor: '#22C55E',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  toastText: {
    fontFamily: FontFamily.semiBold,
    color: '#FFFFFF',
    fontSize: 12,
    flex: 1,
  },

  // Floating Drawing Top Bar
  drawingTopBar: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#22C55E',
    zIndex: 95,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
    gap: 6,
  },
  drawingTopMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  drawingTopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  drawingLiveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  drawingTopTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  drawingTopSub: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    color: '#86EFAC',
  },
  closeDrawBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  topShapeChipsRow: {
    flexDirection: 'row',
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.12)',
    paddingTop: 6,
  },
  topShapeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: Radius.sm,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  topShapeChipActive: {
    backgroundColor: '#16A34A',
    borderColor: '#22C55E',
  },
  topShapeChipText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    color: '#94A3B8',
  },
  topShapeChipTextActive: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
  },
  clearShapeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderRadius: Radius.sm,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.5)',
  },
  clearShapeChipText: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
    color: '#FCA5A5',
  },

  // Collapsible Legend Overlay
  legend: {
    position: 'absolute',
    top: 14,
    right: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    backdropFilter: 'blur(8px)',
    borderRadius: Radius.md,
    padding: 8,
    zIndex: 90,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 4,
  },
  legendTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    color: '#0F172A',
  },
  legendList: {
    marginTop: 6,
    gap: 4,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    color: '#475569',
  },

  keyboardAvoidingWrap: {
    width: '100%',
    zIndex: 90,
  },
  // ─── Add Field Bottom Panel ────────────────
  addFieldBottomPanel: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  addFieldHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  addFieldTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  addFieldSub: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  acresLiveBadge: {
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  acresLiveText: {
    fontFamily: FontFamily.extraBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  acresLiveBadgeError: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  acresLiveTextError: {
    color: '#DC2626',
  },
  areaErrorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 8,
  },
  areaErrorText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 11.5,
    color: '#B91C1C',
    lineHeight: 16,
  },
  saveFieldBtnDisabled: {
    opacity: 0.5,
  },
  fieldNameInputGroup: {
    marginBottom: 10,
  },
  inlineInputsRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  miniLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10.5,
    color: '#475569',
    marginBottom: 3,
  },
  miniTextInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: '#0F172A',
  },
  soilTextureRow: {
    marginBottom: 12,
  },
  soilChipsGroup: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 3,
  },
  soilChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  soilChipActive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  soilChipText: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#475569',
  },
  soilChipTextActive: {
    color: '#15803D',
    fontFamily: FontFamily.bold,
  },
  addFieldActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelFieldBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 11,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelFieldBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: '#64748B',
  },
  saveFieldBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 11,
    borderRadius: Radius.md,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  saveFieldBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },

  closeCardBtn: {
    position: 'absolute',
    top: 10,
    right: 14,
    zIndex: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ─── Bottom Floating Card ──────────────────
  bottomCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  bottomCardHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 8,
  },
  bottomAccent: {
    height: 3,
    borderRadius: 1.5,
    marginBottom: 10,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardCode: {
    fontFamily: FontFamily.extraBold,
    color: '#0F172A',
  },
  mineTag: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  mineTagText: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
    color: '#15803D',
  },
  neighborTag: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  neighborTagText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    color: '#64748B',
  },
  cardName: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  stageTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  stageTagText: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    color: '#FFFFFF',
  },

  // Stats
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    paddingVertical: 8,
    paddingHorizontal: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statCol: {
    alignItems: 'center',
    flex: 1,
  },
  statLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: Colors.light.textCaption,
    marginTop: 2,
  },
  statValue: {
    ...MetricNumberStyle,
    fontSize: 15,
    color: '#0F172A',
  },
  inspectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 12,
    borderRadius: Radius.md,
  },
  inspectBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  selectedFieldActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  communityPlotCard: {
    gap: 2,
  },
  plotOwnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  plotOwnerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  plotOwnerName: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  plotOwnerDistrict: {
    fontSize: 10.5,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    marginTop: 1,
  },
  deleteFieldIconBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Unstarted Cycle Box
  unstartedCycleBox: {
    gap: 10,
  },
  unstartedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    gap: 6,
  },
  unstartedBannerText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#B45309',
    flex: 1,
  },
  startCycleMainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 12,
    borderRadius: Radius.md,
  },
  startCycleMainBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
});
