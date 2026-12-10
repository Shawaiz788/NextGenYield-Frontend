import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  ScrollView,
  Image,
  Alert,
  Platform,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions, CameraType, FlashMode } from 'expo-camera';
import { Accelerometer } from 'expo-sensors';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';

import { useApp } from '@/context/app-context';
import { FontFamily, Spacing, Radius, STAGE_CONFIG, PrimaryButtonShadow, MetricNumberStyle } from '@/constants/theme';
import {
  useApiServerConfig,
  usePredictGrowthStage,
  useServerHealth,
  getConfidenceBadgeColor,
} from '@/hooks/use-growth-stage';
import { GrowthStagePrediction, fetchServerHealth } from '@/services/growth-stage-api';
import { useUploadObservationMutation, useObservationsQuery } from '@/hooks/use-observations';
import { useActiveCropCycleQuery } from '@/hooks/use-crop-cycles';
import { validateVisionPrediction } from '@/services/stage-guard';
import { logger } from '@/services/logger';
import {
  useLaplacianBlurChecker,
  LaplacianBlurResult,
  BLUR_VARIANCE_THRESHOLD,
} from '@/components/laplacian-blur-checker';
import {
  PendingScanItem,
  CaptureSource,
  isConnectivityOrServerUnavailableError,
} from '@/services/pending-scan-queue';
import {
  usePendingScansQuery,
  useEnqueuePendingScanMutation,
  useRemovePendingScanMutation,
  useProcessPendingScanMutation,
} from '@/hooks/use-pending-scans';


export default function CameraScanScreen() {
  const {
    fields,
    selectedField,
    setSelectedFieldId,
    addScanObservation,
    t,
    language,
    fontMultiplier,
    playingAudioId,
    playAudio,
    stopAudio,
  } = useApp();

  const isUrdu = language === 'ur';
  const insets = useSafeAreaInsets();
  const modalBottomPadding = Math.max(insets.bottom, 20);
  const activeCycleFields = React.useMemo(
    () => fields.filter((f) => f.isUserField !== false && f.cycleStatus === 'active'),
    [fields]
  );

  // ─── Backend AI API & Hardware Telemetry ─────────────────────────────────
  const { baseUrl, setBaseUrl } = useApiServerConfig();
  const { isOnline, latencyMs, refetch: refetchHealth } = useServerHealth(baseUrl);
  const predictMutation = usePredictGrowthStage(baseUrl);

  // ─── Camera Hardware State ───────────────────────────────────────────────
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const cameraRef = useRef<CameraView>(null);

  const isFocused = useIsFocused();
  const [showResultSheet, setShowResultSheet] = useState(false);
  const [isServerSettingsOpen, setIsServerSettingsOpen] = useState(false);
  const [isFieldPickerOpen, setIsFieldPickerOpen] = useState(false);
  const [isQueueModalOpen, setIsQueueModalOpen] = useState(false);

  // ─── Sensor Downward Pitch Angle & Motion Stability ─────────────────────
  // Target sweet spot: 45° to 60°
  const [downwardAngle, setDownwardAngle] = useState<number>(52);
  const [isShaky, setIsShaky] = useState<boolean>(false);
  const isAngleGood = downwardAngle >= 45 && downwardAngle <= 60;
  const prevAngleGoodRef = useRef<boolean>(false);
  const lastAccelRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const steadySampleCountRef = useRef<number>(0);

  useEffect(() => {
    if (!isFocused || showResultSheet || isServerSettingsOpen || isFieldPickerOpen || isQueueModalOpen) {
      prevAngleGoodRef.current = false;
      lastAccelRef.current = null;
      steadySampleCountRef.current = 0;
      setIsShaky(false);
      return;
    }

    Accelerometer.setUpdateInterval(200);
    const subscription = Accelerometer.addListener(({ x, y, z }) => {
      // Downward angle relative to ground:
      // In portrait: screen facing user, rear camera pointing down towards wheat canopy.
      const pitchRad = Math.atan2(Math.abs(z), Math.sqrt(x * x + y * y));
      const pitchDeg = Math.round((pitchRad * 180) / Math.PI);
      const clamped = Math.max(0, Math.min(90, pitchDeg));
      setDownwardAngle((prev) => (prev === clamped ? prev : clamped));

      // Motion stability check to warn of handshake blur risk
      if (lastAccelRef.current) {
        const dx = x - lastAccelRef.current.x;
        const dy = y - lastAccelRef.current.y;
        const dz = z - lastAccelRef.current.z;
        const delta = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (delta > 0.09) {
          steadySampleCountRef.current = 0;
          setIsShaky((prev) => (prev ? prev : true));
        } else if (delta < 0.06) {
          steadySampleCountRef.current += 1;
          if (steadySampleCountRef.current >= 3) {
            setIsShaky((prev) => (prev ? false : prev));
          }
        }
      }
      lastAccelRef.current = { x, y, z };

      // Light haptic feedback once entering the good range (only when active screen)
      const inRange = clamped >= 45 && clamped <= 60;
      if (inRange && !prevAngleGoodRef.current) {
        if (Platform.OS !== 'web') {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
      }
      prevAngleGoodRef.current = inRange;
    });

    return () => {
      subscription.remove();
      lastAccelRef.current = null;
      steadySampleCountRef.current = 0;
    };
  }, [isFocused, showResultSheet, isServerSettingsOpen, isFieldPickerOpen, isQueueModalOpen]);

  // ─── Laplacian Blur Guard, Pre-Detection Review & Offline Queue State ───
  const { checkBlur, BlurCheckerBridge } = useLaplacianBlurChecker();
  const [isCheckingBlur, setIsCheckingBlur] = useState(false);
  const [blurResult, setBlurResult] = useState<LaplacianBlurResult | null>(null);
  const [capturedImageUri, setCapturedImageUri] = useState<string | null>(null);
  const [capturedBase64, setCapturedBase64] = useState<string | null>(null);
  const [capturedAngle, setCapturedAngle] = useState<number>(52);
  const [capturedAngleGood, setCapturedAngleGood] = useState<boolean>(true);
  const [captureSource, setCaptureSource] = useState<CaptureSource>('camera');
  const [hasRequestedDetection, setHasRequestedDetection] = useState<boolean>(false);
  const [queuedOfflineItem, setQueuedOfflineItem] = useState<PendingScanItem | null>(null);
  const [activeQueueItemId, setActiveQueueItemId] = useState<string | null>(null);
  const [prediction, setPrediction] = useState<GrowthStagePrediction | null>(null);
  const [inferenceError, setInferenceError] = useState<string | null>(null);
  const [tempUrlInput, setTempUrlInput] = useState(baseUrl);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionTestResult, setConnectionTestResult] = useState<{
    status: 'online' | 'offline';
    message: string;
  } | null>(null);
  const [saveSuccessToast, setSaveSuccessToast] = useState(false);
  const uploadObsMutation = useUploadObservationMutation();
  const { data: activeCycle } = useActiveCropCycleQuery(selectedField?.id);
  const { data: cycleObservations } = useObservationsQuery(activeCycle?.cycle_id);
  const [isUploading, setIsUploading] = useState(false);

  // Offline Pending Scan Queue (TanStack Query)
  const { data: pendingScans = [] } = usePendingScansQuery();
  const enqueuePendingScanMutation = useEnqueuePendingScanMutation();
  const removePendingScanMutation = useRemovePendingScanMutation();
  const processPendingScanMutation = useProcessPendingScanMutation(baseUrl);
  const [isAutoSyncingQueue, setIsAutoSyncingQueue] = useState(false);
  const isSyncingQueueRef = useRef(false);

  const readyScansCount = React.useMemo(
    () => pendingScans.filter((item) => item.status === 'completed' && Boolean(item.prediction)).length,
    [pendingScans]
  );
  const waitingScansCount = React.useMemo(
    () => pendingScans.filter((item) => item.status === 'pending' || item.status === 'processing').length,
    [pendingScans]
  );

  // Compute local-calendar DAS & highest prior verified stage to guard against wrong model predictions
  const currentFieldDas = React.useMemo(() => {
    const raw = activeCycle?.sowing_date || selectedField?.sowingDate;
    if (raw && /^\d{4}-\d{2}-\d{2}/.test(raw.trim())) {
      const [y, m, d] = raw.trim().slice(0, 10).split('-').map(Number);
      const sow = new Date(y, m - 1, d);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.max(1, Math.min(140, Math.round((today.getTime() - sow.getTime()) / 86400000) + 1));
    }
    return selectedField?.daysAfterSowing ?? null;
  }, [activeCycle?.sowing_date, selectedField?.sowingDate, selectedField?.daysAfterSowing]);

  const lastVerifiedStage = React.useMemo(() => {
    if (cycleObservations && cycleObservations.length > 0) {
      return Math.max(...cycleObservations.map((o) => Number(o.stage_index)));
    }
    return null;
  }, [cycleObservations]);

  const predictionValidation = React.useMemo(() => {
    if (!prediction) return null;
    return validateVisionPrediction({
      predictedStageIndex: prediction.stage_index,
      confidence: prediction.confidence,
      das: currentFieldDas,
      lastVerifiedStage,
      isCycleActive: Boolean(activeCycle?.cycle_id || selectedField?.cycleStatus === 'active'),
    });
  }, [prediction, currentFieldDas, lastVerifiedStage, activeCycle?.cycle_id, selectedField?.cycleStatus]);


  const isCameraAudioActive = playingAudioId === 'camera_guidance';
  const isResultAudioActive = playingAudioId === 'result_advice';

  // ─── Auto-Sync Offline Queue Whenever Internet / AI Server Becomes Online ─
  const syncPendingScans = React.useCallback(async () => {
    if (isSyncingQueueRef.current) return;
    const toSync = pendingScans.filter((item) => item.status === 'pending');
    if (toSync.length === 0) return;

    isSyncingQueueRef.current = true;
    setIsAutoSyncingQueue(true);
    let completedAny = false;

    try {
      for (const item of toSync) {
        try {
          const updated = await processPendingScanMutation.mutateAsync(item);
          if (updated?.status === 'completed') {
            completedAny = true;
          }
        } catch (err) {
          if (isConnectivityOrServerUnavailableError(err)) {
            break;
          }
        }
      }
      if (completedAny && Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } finally {
      isSyncingQueueRef.current = false;
      setIsAutoSyncingQueue(false);
    }
  }, [pendingScans, processPendingScanMutation]);

  useEffect(() => {
    if (!isOnline) return;
    const hasPending = pendingScans.some((item) => item.status === 'pending');
    if (hasPending && !isSyncingQueueRef.current) {
      syncPendingScans();
    }
  }, [isOnline, pendingScans, syncPendingScans]);

  // If the user is currently viewing the "Saved Locally" card and background sync finishes it,
  // automatically transition the sheet to show the completed prediction result.
  useEffect(() => {
    if (!queuedOfflineItem || !showResultSheet) return;
    const matched = pendingScans.find((item) => item.id === queuedOfflineItem.id);
    if (matched && matched.status === 'completed' && matched.prediction) {
      setPrediction(matched.prediction);
      setQueuedOfflineItem(null);
      setInferenceError(null);
      setActiveQueueItemId(matched.id);
    }
  }, [pendingScans, queuedOfflineItem, showResultSheet]);

  // ─── Helper: Auto-Save Scan Locally When Offline / Server Unavailable ────
  const saveScanLocallyForLater = async (imageUri: string, errorMessage?: string) => {
    if (activeQueueItemId) {
      const existing = pendingScans.find((item) => item.id === activeQueueItemId);
      if (existing) {
        setQueuedOfflineItem({ ...existing, errorMessage });
        return existing;
      }
    }

    const saved = await enqueuePendingScanMutation.mutateAsync({
      imageUri,
      base64: capturedBase64,
      fieldId: selectedField.id,
      fieldName: selectedField.displayName || selectedField.code,
      fieldCode: selectedField.code,
      cropType: 'wheat',
      capturedAngle,
      isAngleGood: capturedAngleGood,
      captureSource,
      blurResult,
      errorMessage,
    });

    setActiveQueueItemId(saved.id);
    setQueuedOfflineItem(saved);
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    return saved;
  };

  // ─── Inference Invocation (Explicitly Triggered by User) ─────────────────
  const runAiAnalysis = (imageUri: string) => {
    setCapturedImageUri(imageUri);
    setHasRequestedDetection(true);
    setPrediction(null);
    setInferenceError(null);
    setQueuedOfflineItem(null);
    setShowResultSheet(true);

    predictMutation.mutate(
      {
        imageUri,
        fieldId: selectedField.id,
        cropType: 'wheat',
      },
      {
        onSuccess: (data) => {
          setPrediction(data);
          setInferenceError(null);
          setQueuedOfflineItem(null);
          if (activeQueueItemId) {
            removePendingScanMutation.mutate(activeQueueItemId);
            setActiveQueueItemId(null);
          }
        },
        onError: async (err) => {
          const msg = err.message || 'AI backend server error';
          if (isConnectivityOrServerUnavailableError(err)) {
            logger.warn('[NextGenYield:Scan]', 'Server unreachable during inference, saving locally:', msg);
            setInferenceError(msg);
            await saveScanLocallyForLater(imageUri, msg);
          } else {
            setInferenceError(msg);
          }
        },
      }
    );
  };

  // ─── Detect Stage Button Handler on Review Screen ────────────────────────
  const handleDetectStagePress = async () => {
    if (!capturedImageUri || isCheckingBlur || predictMutation.isPending || enqueuePendingScanMutation.isPending) {
      return;
    }

    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }

    setHasRequestedDetection(true);
    setInferenceError(null);

    if (!isOnline) {
      const offlineMsg = t.serverOfflineError;
      logger.warn('[NextGenYield:Scan]', 'AI server offline on Detect press — auto-saving scan locally');
      setInferenceError(offlineMsg);
      await saveScanLocallyForLater(capturedImageUri, offlineMsg);
      return;
    }

    runAiAnalysis(capturedImageUri);
  };

  // ─── Open a Queued / Completed Scan from Offline Queue ───────────────────
  const handleOpenQueuedScanResult = (item: PendingScanItem) => {
    setIsQueueModalOpen(false);
    setCapturedImageUri(item.imageUri);
    setCapturedBase64(null);
    setCapturedAngle(item.capturedAngle);
    setCapturedAngleGood(item.isAngleGood);
    setCaptureSource(item.captureSource);
    setBlurResult(item.blurResult);
    setIsCheckingBlur(false);
    setHasRequestedDetection(true);
    setActiveQueueItemId(item.id);

    if (item.status === 'completed' && item.prediction) {
      setPrediction(item.prediction);
      setQueuedOfflineItem(null);
      setInferenceError(null);
    } else {
      setPrediction(null);
      setQueuedOfflineItem(item);
      setInferenceError(item.errorMessage || null);
    }
    setShowResultSheet(true);
  };

  // ─── Pre-Flight Capture Review & Laplacian Blur Evaluation ───────────────
  // Shows the captured image with angle & blur indicators first; waits for the
  // user to explicitly tap "Detect Growth Stage" instead of auto-sending.
  const handleProcessCapturedImage = async (
    imageUri: string,
    base64?: string | null,
    source: CaptureSource = 'camera'
  ) => {
    const snapAngle = downwardAngle;
    const snapAngleGood = snapAngle >= 45 && snapAngle <= 60;

    setCapturedImageUri(imageUri);
    setCapturedBase64(base64 ?? null);
    setCapturedAngle(snapAngle);
    setCapturedAngleGood(snapAngleGood);
    setCaptureSource(source);
    setHasRequestedDetection(false);
    setQueuedOfflineItem(null);
    setActiveQueueItemId(null);
    setPrediction(null);
    setInferenceError(null);
    setBlurResult(null);
    setIsCheckingBlur(true);
    setShowResultSheet(true);

    const measured = await checkBlur(imageUri, base64);
    setBlurResult(measured);
    setIsCheckingBlur(false);

    if (measured?.isBlurry) {
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      }
      logger.warn('[NextGenYield:Scan]', 'Blurred image flagged during photo review:', measured);
    }
  };

  // ─── Capture via Camera ──────────────────────────────────────────────────
  const handleCapturePhoto = async () => {
    if (!cameraRef.current) return;
    try {
      if (Platform.OS !== 'web') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        base64: true,
        skipProcessing: false,
      });

      if (photo?.uri) {
        await handleProcessCapturedImage(photo.uri, photo.base64, 'camera');
      }
    } catch (err: any) {
      Alert.alert(
        isUrdu ? 'کیمرہ ایرر' : 'Camera Error',
        err?.message || 'Could not capture photo. Try choosing from gallery.'
      );
    }
  };

  // ─── Pick from Device Gallery ────────────────────────────────────────────
  const handlePickGallery = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.85,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        await handleProcessCapturedImage(asset.uri, asset.base64, 'gallery');
      }
    } catch (err: any) {
      Alert.alert('Gallery Error', err?.message || 'Could not open image library');
    }
  };

  // ─── Save Observation to Selected Field ──────────────────────────────────
  const handleSaveObservation = async () => {
    if (!prediction || !capturedImageUri) return;
    if (predictionValidation && !predictionValidation.isValid) {
      return;
    }

    const measuredSharpness = blurResult?.sharpnessScore ?? 95;
    const measuredVariance = blurResult?.laplacianVariance ?? 95.0;

    addScanObservation({
      stageIndex: prediction.stage_index,
      stageName: isUrdu ? prediction.advisory.display_name : prediction.stage_name,
      confidence: prediction.confidence,
      imageUri: capturedImageUri,
      sharpnessScore: measuredSharpness,
      angleScore: capturedAngle,
    });

    if (activeQueueItemId) {
      removePendingScanMutation.mutate(activeQueueItemId);
      setActiveQueueItemId(null);
    }

    if (activeCycle?.cycle_id) {
      setIsUploading(true);
      try {
        const sowingTime = new Date(activeCycle.sowing_date).getTime();
        const diffDays = Math.max(1, Math.floor((Date.now() - sowingTime) / (1000 * 60 * 60 * 24)));
        const das = Math.min(140, diffDays);

        await uploadObsMutation.mutateAsync({
          cycleId: activeCycle.cycle_id,
          stageIndex: prediction.stage_index,
          stageName: prediction.stage_name,
          confidence: prediction.confidence,
          pitchAngleDeg: Math.round(Math.max(0, Math.min(90, capturedAngle)) * 10) / 10,
          blurScore: Math.round(Math.max(0, Math.min(9999.99, measuredVariance)) * 100) / 100,
          das,
          imageUri: capturedImageUri,
        });
        logger.info('Observation persisted to cloud storage & database');
      } catch (err: any) {
        logger.warn('Cloud observation upload error, retained local record:', err?.message || err);
      } finally {
        setIsUploading(false);
      }
    }

    setSaveSuccessToast(true);
    setTimeout(() => {
      setSaveSuccessToast(false);
      setShowResultSheet(false);
      router.push('/(tabs)');
    }, 1200);
  };

  // ─── Test Server Connection (Live Health Endpoint Check) ────────────────
  const handleTestServerConnection = async () => {
    const cleanUrl = (tempUrlInput.trim() || baseUrl).replace(/\/+$/, '');
    if (!cleanUrl || isTestingConnection) return;

    setIsTestingConnection(true);
    setConnectionTestResult(null);

    if (cleanUrl !== baseUrl) {
      setBaseUrl(cleanUrl);
    }

    const start = Date.now();
    try {
      const health = await fetchServerHealth(cleanUrl);
      const elapsed = Date.now() - start;
      const healthy = health?.status === 'healthy' || health?.status === 'online' || Boolean(health?.model_loaded);

      if (healthy) {
        const deviceInfo = health?.device ? ` · ${health.device}` : '';
        setConnectionTestResult({
          status: 'online',
          message: isUrdu
            ? `اے آئی سرور آن لائن ہے (${elapsed}ms${deviceInfo})`
            : `AI Server Online · ${elapsed}ms${deviceInfo}`,
        });
      } else {
        setConnectionTestResult({
          status: 'offline',
          message: isUrdu
            ? `سرور جواب دے رہا ہے لیکن ماڈل تیار نہیں (${health?.status || 'unhealthy'})`
            : `Server responded but model is not ready (${health?.status || 'unhealthy'})`,
        });
      }
    } catch (err: any) {
      logger.warn('[NextGenYield:Scan] Manual health check failed:', err?.message || err);
      setConnectionTestResult({
        status: 'offline',
        message: isUrdu
          ? 'سرور سے رابطہ نہیں ہو سکا۔ یو آر ایل یا انٹرنیٹ چیک کریں۔'
          : `Unreachable: ${err?.message || 'Could not connect to AI server'}`,
      });
    } finally {
      setIsTestingConnection(false);
      // Immediately refresh the TanStack Query health state so the AI Online/Offline pill updates
      setTimeout(() => refetchHealth(), 100);
    }
  };

  // ─── Save Server URL ─────────────────────────────────────────────────────
  const handleSaveServerUrl = () => {
    if (tempUrlInput.trim()) {
      setBaseUrl(tempUrlInput.trim());
      setConnectionTestResult(null);
      setIsServerSettingsOpen(false);
      setTimeout(() => refetchHealth(), 200);
    }
  };

  // Active Stage Color Badge
  const activeStageConfig = prediction
    ? STAGE_CONFIG[prediction.stage_index] || STAGE_CONFIG[0]
    : STAGE_CONFIG[0];
  const badgeColors = prediction
    ? getConfidenceBadgeColor(prediction.confidence_rating, prediction.confidence)
    : null;

  const showPermissionPrompt = Boolean(permission && !permission.granted && Platform.OS !== 'web');

  return (
    <SafeAreaView
      style={showPermissionPrompt ? styles.permissionSafeArea : styles.safeArea}
      edges={['top', 'bottom']}>
      {showPermissionPrompt ? (
        <View style={styles.permissionCard}>
          <View style={styles.permissionIconCircle}>
            <Ionicons name="camera-outline" size={42} color="#16A34A" />
          </View>
          <Text style={[styles.permissionTitle, { fontSize: 20 * fontMultiplier }]}>
            {t.cameraPermissionTitle}
          </Text>
          <Text style={[styles.permissionDesc, { fontSize: 13.5 * fontMultiplier }]}>
            {t.cameraPermissionDesc}
          </Text>

          <TouchableOpacity
            style={styles.grantPermBtn}
            onPress={requestPermission}
            activeOpacity={0.85}>
            <Ionicons name="shield-checkmark" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
            <Text style={styles.grantPermBtnText}>{t.grantPermission}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.permGalleryBtn}
            onPress={handlePickGallery}
            activeOpacity={0.8}>
            <Ionicons name="images-outline" size={18} color="#16A34A" style={{ marginRight: 6 }} />
            <Text style={styles.permGalleryBtnText}>{t.chooseFromGallery}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.permBackBtn}
            onPress={() => router.push('/(tabs)')}
            activeOpacity={0.8}>
            <Text style={styles.permBackBtnText}>{t.cancel}</Text>
          </TouchableOpacity>
        </View>
      ) : (
      /* ─── Real Camera Viewfinder ─── */
      <View style={styles.cameraContainer} collapsable={false}>
        {Platform.OS === 'web' ? (
          <View style={styles.webFallbackContainer}>
            <Ionicons name="camera-reverse-outline" size={64} color="#16A34A" />
            <Text style={styles.webFallbackTitle}>
              {isUrdu ? 'ویب براؤزر کیمرہ موڈ' : 'Web Camera Environment'}
            </Text>
            <Text style={styles.webFallbackSubtitle}>
              {isUrdu
                ? 'براہ کرم گندم کے کھیت کی تصویر گیلری یا فائل سے منتخب کریں'
                : 'Upload or capture a wheat photo to run live FoMo4Wheat ViT inference'}
            </Text>
            <TouchableOpacity style={styles.webPickBtn} onPress={handlePickGallery} activeOpacity={0.85}>
              <Ionicons name="images" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.webPickBtnText}>{t.chooseFromGallery}</Text>
            </TouchableOpacity>
          </View>
        ) : isFocused ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFillObject}
            facing={facing}
            flash={flash}
            active={isFocused && !showResultSheet && !isQueueModalOpen}
          />
        ) : null}

        {/* ─── Top Control Bar ─── */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.iconCircleBtn}
            onPress={() => router.push('/(tabs)')}
            activeOpacity={0.8}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>

          {/* Selected Field Tag (Tappable to Switch Active-Cycle Fields) */}
          <TouchableOpacity
            style={styles.fieldTag}
            onPress={() => setIsFieldPickerOpen(true)}
            activeOpacity={0.8}>
            <View style={styles.fieldTagDot} />
            <Text style={styles.fieldTagText} numberOfLines={1}>
              {selectedField.displayName || selectedField.code}
            </Text>
            <Ionicons name="chevron-down" size={14} color="#FFFFFF" style={{ marginLeft: 4 }} />
          </TouchableOpacity>

          {/* Live Server Health Indicator (Tappable for Server Settings) */}
          <TouchableOpacity
            style={[styles.serverStatusPill, isOnline ? styles.serverOnline : styles.serverOffline]}
            onPress={() => {
              setTempUrlInput(baseUrl);
              setConnectionTestResult(null);
              setIsServerSettingsOpen(true);
            }}
            activeOpacity={0.8}>
            <View style={[styles.serverDot, isOnline ? styles.dotGreen : styles.dotAmber]} />
            <View>
              <Text style={styles.serverStatusText}>
                {isOnline ? 'AI Online' : 'AI Offline'}
              </Text>
              {latencyMs !== null && (
                <Text style={styles.latencySubText}>{latencyMs}ms</Text>
              )}
            </View>
          </TouchableOpacity>

          {/* Audio Spoken Guide for Farmer */}
          <TouchableOpacity
            style={[styles.audioPillBtn, isCameraAudioActive && styles.audioPillBtnActive]}
            onPress={() => {
              const guidanceText = isUrdu
                ? 'کیمرے کو گندم کی فصل کی طرف پینتالیس سے ساٹھ ڈگری کے زاویے پر نیچے جھکائیں۔ جب زاویہ درست ہو جائے تو کیمرے کا بٹن دبائیں۔'
                : 'Tilt camera forty-five to sixty degrees down towards the canopy. When the indicator turns green, tap the shutter to capture.';
              playAudio('camera_guidance', guidanceText);
            }}
            activeOpacity={0.8}>
            <Ionicons
              name={isCameraAudioActive ? 'volume-high' : 'volume-medium-outline'}
              size={15}
              color={isCameraAudioActive ? '#FFFFFF' : '#15803D'}
            />
            <Text style={[styles.audioPillText, isCameraAudioActive && styles.audioPillTextActive]}>
              {isCameraAudioActive ? t.stop : t.listen}
            </Text>
          </TouchableOpacity>
        </View>

        {/* ─── Framing Guide & Real Downward Angle Sensor (45°–60°) ─── */}
        <View style={styles.frameContainer}>
          <View style={[styles.frameBox, isAngleGood && styles.frameBoxGood]}>
            {/* Viewfinder Corner brackets */}
            <View style={[styles.corner, styles.cornerTL, isAngleGood && styles.cornerGood]} />
            <View style={[styles.corner, styles.cornerTR, isAngleGood && styles.cornerGood]} />
            <View style={[styles.corner, styles.cornerBL, isAngleGood && styles.cornerGood]} />
            <View style={[styles.corner, styles.cornerBR, isAngleGood && styles.cornerGood]} />

            {/* Center crosshair */}
            <View style={[styles.crosshairH, isAngleGood && styles.crosshairGood]} />
            <View style={[styles.crosshairV, isAngleGood && styles.crosshairGood]} />
          </View>

          {/* Dynamic Guidance Pill: Good to Go (45°–60°) vs Tilt Directions */}
          <View style={[styles.guidePill, isAngleGood ? styles.guidePillGood : styles.guidePillWarning]}>
            <Ionicons
              name={isAngleGood ? 'checkmark-circle' : 'compass-outline'}
              size={16}
              color="#FFFFFF"
              style={{ marginRight: 6 }}
            />
            <Text style={[styles.guidePillText, { fontSize: 12.5 * fontMultiplier }]}>
              {isAngleGood
                ? t.angleGoodBadge
                : downwardAngle < 45
                ? `${downwardAngle}° · ${t.tiltCameraDown}`
                : `${downwardAngle}° · ${t.tiltCameraUp}`}
            </Text>
          </View>

          {/* Live Angle Badge (Tap to test simulate angles on web/emulator) */}
          <TouchableOpacity
            style={[styles.angleBadge, isAngleGood ? styles.angleBadgeGood : styles.angleBadgeWarning]}
            onPress={() => setDownwardAngle((prev) => (prev === 52 ? 35 : prev === 35 ? 70 : 52))}
            activeOpacity={0.8}>
            <Ionicons name="speedometer-outline" size={13} color="#FFFFFF" style={{ marginRight: 4 }} />
            <Text style={styles.angleBadgeText}>{downwardAngle}°</Text>
          </TouchableOpacity>

          {/* Live Motion / Hand-Shake Blur Guard Indicator */}
          <View style={[styles.motionBadge, isShaky ? styles.motionBadgeShaky : styles.motionBadgeSteady]}>
            <Ionicons
              name={isShaky ? 'hand-left-outline' : 'aperture-outline'}
              size={12}
              color="#FFFFFF"
              style={{ marginRight: 4 }}
            />
            <Text style={styles.motionBadgeText}>
              {isShaky ? t.hudShakyBadge : t.hudSteadyBadge}
            </Text>
          </View>
        </View>

        {/* ─── Saved / Offline Scans Queue Floating Banner ─── */}
        {pendingScans.length > 0 && (
          <View style={styles.queueBannerContainer}>
            <TouchableOpacity
              style={[
                styles.queueBannerPill,
                readyScansCount > 0 ? styles.queueBannerReady : styles.queueBannerPending,
              ]}
              onPress={() => setIsQueueModalOpen(true)}
              activeOpacity={0.85}>
              {isAutoSyncingQueue ? (
                <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 6 }} />
              ) : (
                <Ionicons
                  name={readyScansCount > 0 ? 'checkmark-done-circle' : 'cloud-offline-outline'}
                  size={16}
                  color="#FFFFFF"
                  style={{ marginRight: 6 }}
                />
              )}
              <Text style={styles.queueBannerText} numberOfLines={1}>
                {readyScansCount > 0
                  ? `${readyScansCount} ${
                      readyScansCount === 1 ? t.resultsReadyBanner : t.resultsReadyBannerPlural
                    }`
                  : isAutoSyncingQueue
                  ? t.savedScanStatusSyncing
                  : `${waitingScansCount || pendingScans.length} ${t.queuedOfflineBanner}`}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="#FFFFFF" style={{ marginLeft: 4 }} />
            </TouchableOpacity>
          </View>
        )}

        {/* ─── Bottom Shutter & Controls ─── */}
        <View style={styles.bottomArea}>
          <View style={styles.shutterRow}>
            {/* Gallery Upload */}
            <TouchableOpacity style={styles.sideControlBtn} onPress={handlePickGallery} activeOpacity={0.8}>
              <Ionicons name="images-outline" size={22} color="#FFFFFF" />
              <Text style={styles.sideControlText}>{t.chooseFromGallery}</Text>
            </TouchableOpacity>

            {/* Shutter Capture Button */}
            <TouchableOpacity
              onPress={handleCapturePhoto}
              style={[styles.shutterOuter, isAngleGood && styles.shutterOuterGood]}
              activeOpacity={0.85}>
              <View style={[styles.shutterInner, isAngleGood && styles.shutterInnerGood]}>
                <Ionicons name="camera" size={30} color="#FFFFFF" />
              </View>
            </TouchableOpacity>

            {/* Camera Flip / Flash Control */}
            <View style={styles.rightControlsCol}>
              <TouchableOpacity
                style={styles.miniToolBtn}
                onPress={() => setFacing((prev) => (prev === 'back' ? 'front' : 'back'))}
                activeOpacity={0.8}>
                <Ionicons name="camera-reverse-outline" size={19} color="#FFFFFF" />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.miniToolBtn, flash === 'on' && styles.miniToolBtnActive]}
                onPress={() => setFlash((prev) => (prev === 'off' ? 'on' : 'off'))}
                activeOpacity={0.8}>
                <Ionicons name={flash === 'on' ? 'flash' : 'flash-off'} size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          <Text style={[styles.shutterHint, { fontSize: 11.5 * fontMultiplier }]}>
            {t.holdSteadyHint}
          </Text>
        </View>
      </View>
      )}

      {/* ─── AI Prediction Result Modal Sheet ─── */}
      {showResultSheet && (
      <Modal
        visible
        animationType="slide"
        transparent
        onRequestClose={() => {
          stopAudio();
          setShowResultSheet(false);
        }}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHandle} />

            {/* Header */}
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { fontSize: 17 * fontMultiplier }]}>
                  {!hasRequestedDetection
                    ? t.reviewPhotoTitle
                    : queuedOfflineItem && !prediction
                    ? t.savedOfflineTitle
                    : t.cropStageResult}
                </Text>
                <Text style={styles.modalSubtitle}>FoMo4Wheat ViT-B/14 · {selectedField.code}</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  stopAudio();
                  setShowResultSheet(false);
                }}
                style={styles.modalCloseBtn}>
                <Ionicons name="close" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Content Body */}
            {!hasRequestedDetection ? (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
                {/* Captured Photo Preview */}
                {capturedImageUri && (
                  <View style={styles.reviewImageWrap}>
                    <Image source={{ uri: capturedImageUri }} style={styles.reviewImage} />
                    <View
                      style={[
                        styles.reviewImageAngleTag,
                        captureSource === 'gallery'
                          ? styles.reviewBadgeNeutral
                          : capturedAngleGood
                          ? styles.reviewBadgeGood
                          : styles.reviewBadgeWarn,
                      ]}>
                      <Ionicons
                        name={
                          captureSource === 'gallery'
                            ? 'images-outline'
                            : capturedAngleGood
                            ? 'checkmark-circle'
                            : 'compass-outline'
                        }
                        size={12}
                        color="#FFFFFF"
                        style={{ marginRight: 4 }}
                      />
                      <Text style={styles.resultImageTagText}>
                        {captureSource === 'gallery'
                          ? isUrdu
                            ? 'گیلری تصویر'
                            : 'Gallery'
                          : `${capturedAngle}°`}
                      </Text>
                    </View>

                    {!isCheckingBlur && blurResult && (
                      <View
                        style={
                          blurResult.isBlurry
                            ? styles.resultImageBlurBadgeFail
                            : styles.resultImageBlurBadgePass
                        }>
                        <Ionicons
                          name={blurResult.isBlurry ? 'warning' : 'checkmark-circle'}
                          size={12}
                          color="#FFFFFF"
                          style={{ marginRight: 4 }}
                        />
                        <Text style={styles.resultImageTagText}>
                          {blurResult.isBlurry ? t.blurFailedBadge : t.blurPassedBadge}
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Quality Indicators Checklist */}
                <View style={styles.reviewChecklistCard}>
                  <Text style={styles.reviewChecklistTitle}>{t.reviewQualityChecklist}</Text>

                  {/* 1. Angle Quality Row */}
                  <View
                    style={[
                      styles.qualityIndicatorRow,
                      captureSource === 'gallery'
                        ? styles.qualityRowNeutral
                        : capturedAngleGood
                        ? styles.qualityRowPass
                        : styles.qualityRowWarn,
                    ]}>
                    <View
                      style={[
                        styles.qualityIconCircle,
                        captureSource === 'gallery'
                          ? styles.qualityIconNeutral
                          : capturedAngleGood
                          ? styles.qualityIconPass
                          : styles.qualityIconWarn,
                      ]}>
                      <Ionicons
                        name={
                          captureSource === 'gallery'
                            ? 'images-outline'
                            : capturedAngleGood
                            ? 'checkmark-circle'
                            : 'alert-circle'
                        }
                        size={18}
                        color={
                          captureSource === 'gallery'
                            ? '#475569'
                            : capturedAngleGood
                            ? '#16A34A'
                            : '#D97706'
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.qualityRowLabel}>{t.reviewAngleLabel}</Text>
                      <Text
                        style={[
                          styles.qualityRowValue,
                          {
                            color:
                              captureSource === 'gallery'
                                ? '#334155'
                                : capturedAngleGood
                                ? '#15803D'
                                : '#B45309',
                          },
                        ]}>
                        {captureSource === 'gallery'
                          ? t.reviewAngleGallery
                          : capturedAngleGood
                          ? `${capturedAngle}° · ${t.reviewAngleGood}`
                          : `${capturedAngle}° · ${
                              capturedAngle < 45 ? t.reviewAngleTooLow : t.reviewAngleTooHigh
                            }`}
                      </Text>
                    </View>
                  </View>

                  {/* 2. Blur / Sharpness Quality Row */}
                  <View
                    style={[
                      styles.qualityIndicatorRow,
                      isCheckingBlur || !blurResult
                        ? styles.qualityRowNeutral
                        : blurResult.isBlurry
                        ? styles.qualityRowFail
                        : styles.qualityRowPass,
                    ]}>
                    <View
                      style={[
                        styles.qualityIconCircle,
                        isCheckingBlur || !blurResult
                          ? styles.qualityIconNeutral
                          : blurResult.isBlurry
                          ? styles.qualityIconFail
                          : styles.qualityIconPass,
                      ]}>
                      {isCheckingBlur ? (
                        <ActivityIndicator size="small" color="#16A34A" />
                      ) : (
                        <Ionicons
                          name={
                            !blurResult
                              ? 'help-circle-outline'
                              : blurResult.isBlurry
                              ? 'eye-off-outline'
                              : 'checkmark-circle'
                          }
                          size={18}
                          color={
                            !blurResult
                              ? '#475569'
                              : blurResult.isBlurry
                              ? '#DC2626'
                              : '#16A34A'
                          }
                        />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.qualityRowLabel}>{t.reviewBlurLabel}</Text>
                      <Text
                        style={[
                          styles.qualityRowValue,
                          {
                            color:
                              isCheckingBlur || !blurResult
                                ? '#334155'
                                : blurResult.isBlurry
                                ? '#B91C1C'
                                : '#15803D',
                          },
                        ]}>
                        {isCheckingBlur
                          ? t.reviewBlurChecking
                          : !blurResult
                          ? t.reviewBlurUnavailable
                          : blurResult.isBlurry
                          ? t.reviewBlurBad
                          : t.reviewBlurGood}
                      </Text>
                      {!isCheckingBlur && blurResult && (
                        <Text style={styles.qualityRowMeta}>
                          {t.blurSharpnessLabel}: {blurResult.sharpnessScore}% · {t.blurLaplacianScore}:{' '}
                          {blurResult.laplacianVariance.toFixed(1)} (min {BLUR_VARIANCE_THRESHOLD})
                        </Text>
                      )}
                    </View>
                  </View>
                </View>

                {/* Offline Notice Banner when AI server is currently unreachable */}
                {!isOnline && (
                  <View style={styles.reviewOfflineBanner}>
                    <Ionicons name="cloud-offline-outline" size={18} color="#B45309" style={{ marginTop: 1 }} />
                    <Text style={styles.reviewOfflineBannerText}>{t.reviewOfflineHint}</Text>
                  </View>
                )}

                {/* Review Action Buttons */}
                <View style={styles.reviewActionsCol}>
                  <TouchableOpacity
                    style={[
                      styles.detectPrimaryBtn,
                      blurResult?.isBlurry && styles.detectWarnBtn,
                      (isCheckingBlur || enqueuePendingScanMutation.isPending) && { opacity: 0.65 },
                    ]}
                    disabled={isCheckingBlur || enqueuePendingScanMutation.isPending}
                    onPress={handleDetectStagePress}
                    activeOpacity={0.85}>
                    {isCheckingBlur || enqueuePendingScanMutation.isPending ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 8 }} />
                        <Text style={styles.detectPrimaryBtnText}>
                          {isCheckingBlur ? t.reviewBlurChecking : isUrdu ? 'محفوظ ہو رہا ہے...' : 'Saving locally...'}
                        </Text>
                      </>
                    ) : (
                      <>
                        <Ionicons
                          name={!isOnline ? 'cloud-upload-outline' : 'sparkles'}
                          size={18}
                          color="#FFFFFF"
                          style={{ marginRight: 8 }}
                        />
                        <Text style={styles.detectPrimaryBtnText}>
                          {!isOnline
                            ? t.detectStageSavingOfflineBtn
                            : blurResult?.isBlurry
                            ? t.detectStageAnywayBtn
                            : t.detectStageBtn}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.reviewRetakeBtn}
                    onPress={() => {
                      stopAudio();
                      setShowResultSheet(false);
                    }}
                    activeOpacity={0.8}>
                    <Ionicons name="camera-outline" size={17} color="#475569" style={{ marginRight: 6 }} />
                    <Text style={styles.reviewRetakeBtnText}>{t.retakePhoto}</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            ) : predictMutation.isPending ? (
              <View style={styles.inferenceLoadingBox}>
                <ActivityIndicator size="large" color="#16A34A" />
                <Text style={styles.loadingTitle}>{t.aiAnalyzing}</Text>
                <Text style={styles.loadingSubtitle}>
                  {isUrdu
                    ? 'گندم کے تصویری خدوخال کا کلاسیفائر ماڈل سے تجزیہ ہو رہا ہے...'
                    : 'Passing 518×518 canopy patch through vision transformer layers...'}
                </Text>
              </View>
            ) : queuedOfflineItem && !prediction ? (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
                {capturedImageUri && (
                  <View style={styles.resultImageWrap}>
                    <Image source={{ uri: capturedImageUri }} style={styles.resultImage} />
                    <View style={styles.resultImageTag}>
                      <Ionicons name="cloud-offline-outline" size={11} color="#FFFFFF" style={{ marginRight: 4 }} />
                      <Text style={styles.resultImageTagText}>{t.savedScanStatusPending}</Text>
                    </View>
                  </View>
                )}

                <View style={styles.offlineSavedCard}>
                  <View style={styles.offlineSavedIconCircle}>
                    <Ionicons name="save-outline" size={28} color="#D97706" />
                  </View>
                  <Text style={[styles.offlineSavedTitle, { fontSize: 16 * fontMultiplier }]}>
                    {t.savedOfflineTitle}
                  </Text>
                  <Text style={[styles.offlineSavedDesc, { fontSize: 12.5 * fontMultiplier }]}>
                    {t.savedOfflineDesc}
                  </Text>

                  {inferenceError && (
                    <Text style={styles.offlineSavedErrorNote} numberOfLines={2}>
                      {inferenceError} ({baseUrl})
                    </Text>
                  )}

                  <View style={styles.errorActionsRow}>
                    <TouchableOpacity
                      style={styles.retryBtn}
                      onPress={() => {
                        refetchHealth();
                        if (capturedImageUri) runAiAnalysis(capturedImageUri);
                      }}
                      activeOpacity={0.85}>
                      <Ionicons name="refresh" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                      <Text style={styles.retryBtnText}>
                        {isUrdu ? 'دوبارہ کوشش کریں' : 'Retry Now'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.configServerBtn}
                      onPress={() => setIsServerSettingsOpen(true)}
                      activeOpacity={0.85}>
                      <Ionicons name="settings-outline" size={16} color="#16A34A" style={{ marginRight: 6 }} />
                      <Text style={styles.configServerBtnText}>
                        {isUrdu ? 'سرور سیٹنگز' : 'Server Settings'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.offlineBottomActions}>
                    <TouchableOpacity
                      style={styles.offlineViewQueueBtn}
                      onPress={() => {
                        setShowResultSheet(false);
                        setIsQueueModalOpen(true);
                      }}
                      activeOpacity={0.8}>
                      <Ionicons name="layers-outline" size={15} color="#0F172A" style={{ marginRight: 6 }} />
                      <Text style={styles.offlineViewQueueBtnText}>
                        {t.savedScansQueueBtn} ({pendingScans.length})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.offlineDoneBtn}
                      onPress={() => setShowResultSheet(false)}
                      activeOpacity={0.8}>
                      <Text style={styles.offlineDoneBtnText}>{t.done}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </ScrollView>
            ) : inferenceError ? (
              <View style={styles.errorContainer}>
                <View style={styles.errorIconCircle}>
                  <Ionicons name="alert-circle" size={38} color="#DC2626" />
                </View>
                <Text style={styles.errorTitle}>
                  {isUrdu ? 'اے آئی سرور ایرر' : 'AI Inference Connection Error'}
                </Text>
                <Text style={styles.errorDesc}>{inferenceError}</Text>
                <Text style={styles.errorTargetUrl}>Server Target: {baseUrl}</Text>

                <View style={styles.errorActionsRow}>
                  <TouchableOpacity
                    style={styles.retryBtn}
                    onPress={() => capturedImageUri && runAiAnalysis(capturedImageUri)}
                    activeOpacity={0.85}>
                    <Ionicons name="refresh" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                    <Text style={styles.retryBtnText}>Retry Analysis</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.configServerBtn}
                    onPress={() => setIsServerSettingsOpen(true)}
                    activeOpacity={0.85}>
                    <Ionicons name="settings-outline" size={16} color="#16A34A" style={{ marginRight: 6 }} />
                    <Text style={styles.configServerBtnText}>Server Settings</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : prediction ? (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
                {/* Image Snapshot Preview */}
                {capturedImageUri && (
                  <View style={styles.resultImageWrap}>
                    <Image source={{ uri: capturedImageUri }} style={styles.resultImage} />
                    <View style={styles.resultImageTag}>
                      <Ionicons name="compass" size={11} color="#FFFFFF" style={{ marginRight: 4 }} />
                      <Text style={styles.resultImageTagText}>
                        {captureSource === 'gallery'
                          ? isUrdu
                            ? 'گیلری تصویر'
                            : 'Gallery Photo'
                          : `${capturedAngle}° Downward Angle`}
                      </Text>
                    </View>
                    {blurResult && (
                      <View
                        style={
                          blurResult.isBlurry
                            ? styles.resultImageBlurBadgeFail
                            : styles.resultImageBlurBadgePass
                        }>
                        <Ionicons
                          name={blurResult.isBlurry ? 'warning' : 'checkmark-circle'}
                          size={11}
                          color="#FFFFFF"
                          style={{ marginRight: 4 }}
                        />
                        <Text style={styles.resultImageTagText}>
                          {blurResult.isBlurry ? t.blurFailedBadge : t.blurPassedBadge}
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Laplacian Image Quality Check Summary */}
                {blurResult && (
                  <View
                    style={[
                      styles.blurCheckResultCard,
                      blurResult.isBlurry
                        ? styles.blurCheckResultBlurry
                        : styles.blurCheckResultSharp,
                    ]}>
                    <View style={styles.blurCheckResultHeader}>
                      <Ionicons
                        name={blurResult.isBlurry ? 'alert-circle' : 'checkmark-circle'}
                        size={16}
                        color={blurResult.isBlurry ? '#D97706' : '#16A34A'}
                      />
                      <Text
                        style={[
                          styles.blurCheckResultStatus,
                          { color: blurResult.isBlurry ? '#B45309' : '#15803D' },
                        ]}>
                        {t.blurStatusLabel}:{' '}
                        {blurResult.isBlurry ? t.blurStatusBlurry : t.blurStatusSharp}
                      </Text>
                    </View>
                    <Text style={styles.blurCheckResultMeta}>
                      {t.blurLaplacianScore}: {blurResult.laplacianVariance.toFixed(1)} ·{' '}
                      {t.blurSharpnessLabel}: {blurResult.sharpnessScore}%
                    </Text>
                  </View>
                )}

                {/* Wrong / Mismatched Prediction Guard: Block Applying & Require Retake */}
                {predictionValidation && !predictionValidation.isValid ? (
                  <View style={styles.rejectedCard}>
                    <View style={styles.rejectedIconCircle}>
                      <Ionicons name="alert-circle" size={32} color="#DC2626" />
                    </View>
                    <Text style={styles.rejectedTitle}>
                      {isUrdu ? predictionValidation.titleUr : predictionValidation.titleEn}
                    </Text>
                    <Text style={styles.rejectedBody}>
                      {isUrdu ? predictionValidation.messageUr : predictionValidation.messageEn}
                    </Text>

                    <View style={styles.rejectedTipsBox}>
                      <Text style={styles.rejectedTipsHeader}>
                        {isUrdu ? 'درست تصویر کے لیے نکات' : 'Tips for an accurate scan'}
                      </Text>
                      <Text style={styles.rejectedTipLine}>
                        • {isUrdu ? 'فصل کے اوپر تقریباً 1 میٹر فاصلے سے 45°–60° زاویے پر تصویر لیں' : 'Hold camera ~1m above wheat canopy at a 45°–60° downward angle'}
                      </Text>
                      <Text style={styles.rejectedTipLine}>
                        • {isUrdu ? 'صرف گندم کے پودوں کو فریم میں رکھیں، مٹی یا غیر متعلقہ چیزوں سے بچیں' : 'Fill the frame with wheat plants — avoid bare soil, hands, or sky'}
                      </Text>
                      <Text style={styles.rejectedTipLine}>
                        • {isUrdu ? 'واضح دن کی روشنی میں ہاتھ ساکن رکھ کر تصویر لیں' : 'Capture in clear daylight while holding the phone steady'}
                      </Text>
                    </View>

                    <TouchableOpacity
                      onPress={() => {
                        stopAudio();
                        setPrediction(null);
                        setShowResultSheet(false);
                      }}
                      style={styles.rejectedRetakeBtn}
                      activeOpacity={0.85}>
                      <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
                      <Text style={styles.rejectedRetakeBtnText}>
                        {isUrdu ? 'دوبارہ تصویر لیں' : 'Retake Photo'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                <>
                {/* Detected Stage Banner (Peak-End Celebratory Vision Card) */}
                <View style={[styles.stageBannerCard, { borderColor: activeStageConfig.color, backgroundColor: activeStageConfig.lightBg + '55' }]}>
                  <View style={styles.stageBannerTop}>
                    <View
                      style={[
                        styles.confidenceBadge,
                        { backgroundColor: badgeColors?.bg, borderColor: badgeColors?.border },
                      ]}>
                      <Ionicons name="sparkles" size={12} color={badgeColors?.badge || '#16A34A'} />
                      <Text style={[styles.confidenceBadgeText, { color: badgeColors?.text }]}>
                        {(prediction.confidence * 100).toFixed(1)}% {t.confidenceMatch}
                      </Text>
                    </View>

                    <View style={styles.stageIndexPill}>
                      <Text style={styles.stageIndexText}>
                        {prediction.stage_index + 1} {t.ofSix}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.stageHeadingText, { fontSize: 21 * fontMultiplier }]}>
                    {isUrdu ? prediction.advisory.display_name : prediction.stage_name.toUpperCase()}
                  </Text>
                  <Text style={[styles.stageObjectiveText, { fontSize: 13 * fontMultiplier }]}>
                    {prediction.advisory.primary_objective}
                  </Text>

                  {/* Telemetry metadata */}
                  <View style={styles.telemetryRow}>
                    <Text style={styles.telemetryText}>
                      Latency: {prediction.model_metadata.inference_latency_ms}ms · Device: {prediction.model_metadata.device}
                    </Text>
                  </View>
                </View>

                {/* Probability Distribution */}
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionHeading}>{t.aiProbabilityDistribution}</Text>
                  {Object.entries(prediction.probabilities).map(([stageKey, prob]) => {
                    const pct = Math.round(prob * 100);
                    const isWinner = stageKey.toLowerCase() === prediction.stage_name.toLowerCase();
                    return (
                      <View key={stageKey} style={styles.probRow}>
                        <Text style={[styles.probLabel, isWinner && styles.probLabelWinner]}>
                          {stageKey.charAt(0).toUpperCase() + stageKey.slice(1)}
                        </Text>
                        <View style={styles.probBarTrack}>
                          <View
                            style={[
                              styles.probBarFill,
                              {
                                width: `${pct}%`,
                                backgroundColor: isWinner ? '#16A34A' : '#94A3B8',
                              },
                            ]}
                          />
                        </View>
                        <Text style={[styles.probVal, isWinner && styles.probValWinner]}>{pct}%</Text>
                      </View>
                    );
                  })}
                </View>

                {/* Agronomic Advisory Guide */}
                <View style={styles.sectionCard}>
                  <View style={styles.advisoryHeaderRow}>
                    <Text style={styles.sectionHeading}>{t.aiAgronomicAdvisory}</Text>
                    <TouchableOpacity
                      onPress={() => {
                        if (!prediction) return;
                        const stageTitle = isUrdu ? prediction.advisory.display_name : prediction.stage_name;
                        const objective = prediction.advisory.primary_objective;
                        const water = prediction.advisory.irrigation_guidance;
                        const nutrient = prediction.advisory.nutrient_guidance;
                        const protection = prediction.advisory.protection_guidance;
                        const riskAlerts = prediction.advisory.risk_alerts?.join('. ') || '';

                        const speechText = isUrdu
                          ? `تشخیص شدہ مرحلہ: ${stageTitle}۔ بنیادی مقصد: ${objective}۔ آبپاشی: ${water}۔ کھاد کا استعمال: ${nutrient}۔ بیماری سے بچاؤ: ${protection}۔ ضروری انتباہ: ${riskAlerts}`
                          : `Predicted stage: ${stageTitle}. Primary objective: ${objective}. Water management: ${water}. Fertilizer guidance: ${nutrient}. Crop protection: ${protection}. Risk alert: ${riskAlerts}`;

                        playAudio('result_advice', speechText);
                      }}
                      style={[styles.miniAudioBtn, isResultAudioActive && styles.miniAudioBtnActive]}
                      activeOpacity={0.8}>
                      <Ionicons
                        name={isResultAudioActive ? 'volume-high' : 'volume-medium-outline'}
                        size={14}
                        color={isResultAudioActive ? '#FFFFFF' : '#15803D'}
                      />
                      <Text style={[styles.miniAudioBtnText, isResultAudioActive && styles.miniAudioBtnTextActive]}>
                        {isResultAudioActive ? t.stop : t.listen}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Advisory Item: Water Management */}
                  <View style={styles.advisoryItem}>
                    <View style={[styles.advisoryDot, { backgroundColor: '#0284C7' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.advisoryItemTitle}>{t.aiWaterManagement}</Text>
                      <Text style={styles.advisoryItemBody}>{prediction.advisory.irrigation_guidance}</Text>
                    </View>
                  </View>

                  {/* Advisory Item: Nutrients */}
                  <View style={styles.advisoryItem}>
                    <View style={[styles.advisoryDot, { backgroundColor: '#16A34A' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.advisoryItemTitle}>{t.aiNutrientGuidance}</Text>
                      <Text style={styles.advisoryItemBody}>{prediction.advisory.nutrient_guidance}</Text>
                    </View>
                  </View>

                  {/* Advisory Item: Protection */}
                  <View style={styles.advisoryItem}>
                    <View style={[styles.advisoryDot, { backgroundColor: '#D97706' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.advisoryItemTitle}>{t.aiScoutingProtection}</Text>
                      <Text style={styles.advisoryItemBody}>{prediction.advisory.protection_guidance}</Text>
                    </View>
                  </View>

                  {/* Risk alerts */}
                  {prediction.advisory.risk_alerts.map((alertText, idx) => (
                    <View key={idx} style={styles.alertBox}>
                      <Ionicons name="warning-outline" size={15} color="#DC2626" style={{ marginRight: 6 }} />
                      <Text style={styles.alertText}>{alertText}</Text>
                    </View>
                  ))}
                </View>

                {/* Actions */}
                <View style={styles.modalButtonsRow}>
                  <TouchableOpacity
                    onPress={handleSaveObservation}
                    disabled={isUploading}
                    style={[styles.saveObservationBtn, isUploading && { opacity: 0.85 }]}
                    activeOpacity={0.85}>
                    {isUploading ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 6 }} />
                        <Text style={styles.saveObservationBtnText}>
                          {language === 'ur' ? 'محفوظ ہو رہا ہے...' : 'Uploading...'}
                        </Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                        <Text style={styles.saveObservationBtnText}>
                          {saveSuccessToast ? (language === 'ur' ? 'محفوظ ہو گیا!' : 'Saved!') : t.saveToTimeline}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      stopAudio();
                      setShowResultSheet(false);
                    }}
                    style={styles.retakeBtn}
                    activeOpacity={0.8}>
                    <Text style={styles.retakeBtnText}>{t.retakePhoto}</Text>
                  </TouchableOpacity>
                </View>
                </>
                )}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
      )}

      {/* ─── Server URL Configuration Modal ─── */}
      {isServerSettingsOpen && (
      <Modal
        visible
        animationType="fade"
        transparent
        onRequestClose={() => setIsServerSettingsOpen(false)}>
        <View style={styles.settingsModalOverlay}>
          <View style={styles.settingsModalCard}>
            <View style={styles.settingsHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="server-outline" size={20} color="#16A34A" />
                <Text style={styles.settingsTitle}>{t.aiServerSettings}</Text>
              </View>
              <TouchableOpacity onPress={() => setIsServerSettingsOpen(false)}>
                <Ionicons name="close" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.settingsInputLabel}>{t.serverUrlLabel}</Text>
            <TextInput
              value={tempUrlInput}
              onChangeText={(txt) => {
                setTempUrlInput(txt);
                if (connectionTestResult) setConnectionTestResult(null);
              }}
              placeholder="https://your-tunnel.link or http://192.168.1.X:8000"
              style={styles.serverTextInput}
              autoCapitalize="none"
              autoCorrect={false}
            />

            {connectionTestResult && (
              <View
                style={[
                  styles.testResultBanner,
                  connectionTestResult.status === 'online'
                    ? styles.testResultOnline
                    : styles.testResultOffline,
                ]}>
                <Ionicons
                  name={connectionTestResult.status === 'online' ? 'checkmark-circle' : 'alert-circle'}
                  size={16}
                  color={connectionTestResult.status === 'online' ? '#15803D' : '#DC2626'}
                />
                <Text
                  style={[
                    styles.testResultText,
                    { color: connectionTestResult.status === 'online' ? '#15803D' : '#991B1B' },
                  ]}>
                  {connectionTestResult.message}
                </Text>
              </View>
            )}

            <View style={styles.settingsActionsRow}>
              <TouchableOpacity
                style={[styles.settingsTestBtn, isTestingConnection && { opacity: 0.7 }]}
                disabled={isTestingConnection}
                onPress={handleTestServerConnection}
                activeOpacity={0.85}>
                {isTestingConnection ? (
                  <ActivityIndicator size="small" color="#16A34A" style={{ marginRight: 6 }} />
                ) : (
                  <Ionicons name="pulse-outline" size={16} color="#16A34A" style={{ marginRight: 5 }} />
                )}
                <Text style={styles.settingsTestBtnText}>
                  {isTestingConnection
                    ? (isUrdu ? 'چیک ہو رہا ہے...' : 'Testing...')
                    : t.aiTestConnection}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.settingsSaveBtn}
                onPress={handleSaveServerUrl}
                activeOpacity={0.85}>
                <Ionicons name="checkmark" size={16} color="#FFFFFF" style={{ marginRight: 4 }} />
                <Text style={styles.settingsSaveBtnText}>{t.saveServerUrl}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      )}

      {/* ─── Active-Cycle Field Picker Modal ─── */}
      {isFieldPickerOpen && (
        <Modal
          visible
          animationType="fade"
          transparent
          onRequestClose={() => setIsFieldPickerOpen(false)}>
          <TouchableOpacity
            style={styles.settingsModalOverlay}
            activeOpacity={1}
            onPress={() => setIsFieldPickerOpen(false)}>
            <TouchableOpacity activeOpacity={1} style={styles.fieldPickerCard}>
              <View style={styles.settingsHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="leaf-outline" size={20} color="#16A34A" />
                  <Text style={styles.settingsTitle}>
                    {isUrdu ? 'کھیت منتخب کریں' : 'Select Active Field'}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setIsFieldPickerOpen(false)}>
                  <Ionicons name="close" size={20} color="#64748B" />
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldPickerSub}>
                {isUrdu
                  ? 'صرف وہ کھیت دکھائے جا رہے ہیں جن کا فصل دورانیہ شروع ہو چکا ہے'
                  : 'Only fields with a started crop cycle can be scanned'}
              </Text>

              {activeCycleFields.length === 0 ? (
                <View style={styles.fieldPickerEmpty}>
                  <Ionicons name="information-circle-outline" size={26} color="#D97706" />
                  <Text style={styles.fieldPickerEmptyText}>
                    {isUrdu
                      ? 'ابھی کسی کھیت کا فصل دورانیہ شروع نہیں ہوا۔ پہلے ہوم اسکرین سے دورانیہ شروع کریں۔'
                      : 'No fields have an active crop cycle yet. Start a crop cycle on the Home screen first.'}
                  </Text>
                  <TouchableOpacity
                    style={styles.fieldPickerGoHomeBtn}
                    onPress={() => {
                      setIsFieldPickerOpen(false);
                      router.push('/(tabs)');
                    }}
                    activeOpacity={0.85}>
                    <Text style={styles.fieldPickerGoHomeText}>
                      {isUrdu ? 'ہوم اسکرین پر جائیں' : 'Go to Home'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <ScrollView style={{ maxHeight: 300 }} showsVerticalScrollIndicator={false}>
                  {activeCycleFields.map((f) => {
                    const isSelected = f.id === selectedField.id;
                    return (
                      <TouchableOpacity
                        key={f.id}
                        style={[styles.fieldPickerRow, isSelected && styles.fieldPickerRowActive]}
                        activeOpacity={0.8}
                        onPress={() => {
                          setSelectedFieldId(f.id);
                          setIsFieldPickerOpen(false);
                        }}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.fieldPickerName, isSelected && { color: '#15803D' }]}>
                            {f.displayName}
                          </Text>
                          <Text style={styles.fieldPickerMeta}>
                            {f.areaAcres} {isUrdu ? 'ایکڑ' : 'ac'} · {f.wheatVariety || 'Wheat'}
                          </Text>
                        </View>
                        {isSelected ? (
                          <Ionicons name="checkmark-circle" size={20} color="#16A34A" />
                        ) : (
                          <Ionicons name="ellipse-outline" size={20} color="#CBD5E1" />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      )}

      {/* ─── Offline Saved & Pending Scans Queue Modal ─── */}
      {isQueueModalOpen && (
        <Modal
          visible
          animationType="slide"
          transparent
          onRequestClose={() => setIsQueueModalOpen(false)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.modalCard, { paddingBottom: modalBottomPadding }]}>
              <View style={styles.modalHandle} />

              <View style={styles.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modalTitle, { fontSize: 17 * fontMultiplier }]}>
                    {t.savedScansModalTitle}
                  </Text>
                  <Text style={styles.modalSubtitle}>{t.savedScansModalSub}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setIsQueueModalOpen(false)}
                  style={styles.modalCloseBtn}>
                  <Ionicons name="close" size={20} color="#64748B" />
                </TouchableOpacity>
              </View>

              {isOnline && waitingScansCount > 0 && (
                <TouchableOpacity
                  style={[styles.queueSyncAllBtn, isAutoSyncingQueue && { opacity: 0.7 }]}
                  disabled={isAutoSyncingQueue}
                  onPress={syncPendingScans}
                  activeOpacity={0.85}>
                  {isAutoSyncingQueue ? (
                    <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 6 }} />
                  ) : (
                    <Ionicons name="sync" size={15} color="#FFFFFF" style={{ marginRight: 6 }} />
                  )}
                  <Text style={styles.queueSyncAllBtnText}>
                    {isAutoSyncingQueue ? t.savedScanStatusSyncing : t.syncAllNowBtn}
                  </Text>
                </TouchableOpacity>
              )}

              {pendingScans.length === 0 ? (
                <View style={styles.queueEmptyBox}>
                  <Ionicons name="checkmark-circle-outline" size={34} color="#94A3B8" />
                  <Text style={styles.queueEmptyText}>{t.savedScansEmpty}</Text>
                </View>
              ) : (
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  style={{ maxHeight: 460 }}
                  contentContainerStyle={{ paddingVertical: 12, gap: 10 }}>
                  {pendingScans.map((item) => {
                    const isReady = item.status === 'completed' && Boolean(item.prediction);
                    const isProcessing = item.status === 'processing';
                    const isFailed = item.status === 'failed';
                    const capturedTimeStr = new Date(item.capturedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <View
                        key={item.id}
                        style={[styles.queueItemCard, isReady && styles.queueItemCardReady]}>
                        <Image source={{ uri: item.imageUri }} style={styles.queueItemThumb} />
                        <View style={{ flex: 1, gap: 4 }}>
                          <View style={styles.queueItemTopRow}>
                            <Text style={styles.queueItemField} numberOfLines={1}>
                              {item.fieldName}
                            </Text>
                            <Text style={styles.queueItemTime}>{capturedTimeStr}</Text>
                          </View>

                          {/* Mini Angle & Blur Meta */}
                          <Text style={styles.queueItemMeta}>
                            {item.captureSource === 'gallery'
                              ? isUrdu
                                ? 'گیلری'
                                : 'Gallery'
                              : `${item.capturedAngle}° ${item.isAngleGood ? '✓' : '⚠'}`}
                            {item.blurResult
                              ? ` · ${
                                  item.blurResult.isBlurry
                                    ? isUrdu
                                      ? 'دھندلی'
                                      : 'Blurry'
                                    : `${item.blurResult.sharpnessScore}% ${isUrdu ? 'واضح' : 'Sharp'}`
                                }`
                              : ''}
                          </Text>

                          {/* Status Pill */}
                          <View style={styles.queueItemFooterRow}>
                            {isReady && item.prediction ? (
                              <View style={styles.queueStatusBadgeReady}>
                                <Ionicons name="sparkles" size={11} color="#15803D" />
                                <Text style={styles.queueStatusTextReady}>
                                  {item.prediction.stage_name.toUpperCase()} ·{' '}
                                  {Math.round(item.prediction.confidence * 100)}%
                                </Text>
                              </View>
                            ) : isProcessing ? (
                              <View style={styles.queueStatusBadgeSyncing}>
                                <ActivityIndicator size="small" color="#0369A1" />
                                <Text style={styles.queueStatusTextSyncing}>
                                  {t.savedScanStatusSyncing}
                                </Text>
                              </View>
                            ) : isFailed ? (
                              <View style={styles.queueStatusBadgeFailed}>
                                <Ionicons name="alert-circle" size={11} color="#B91C1C" />
                                <Text style={styles.queueStatusTextFailed}>
                                  {t.savedScanStatusFailed}
                                </Text>
                              </View>
                            ) : (
                              <View style={styles.queueStatusBadgePending}>
                                <Ionicons name="time-outline" size={11} color="#B45309" />
                                <Text style={styles.queueStatusTextPending}>
                                  {t.savedScanStatusPending}
                                </Text>
                              </View>
                            )}
                          </View>

                          {/* Action Buttons */}
                          <View style={styles.queueItemActions}>
                            {isReady ? (
                              <TouchableOpacity
                                style={styles.queueViewResultBtn}
                                onPress={() => handleOpenQueuedScanResult(item)}
                                activeOpacity={0.85}>
                                <Text style={styles.queueViewResultBtnText}>{t.viewResultBtn}</Text>
                              </TouchableOpacity>
                            ) : (
                              <TouchableOpacity
                                style={[
                                  styles.queueDetectNowBtn,
                                  (!isOnline || isProcessing) && { opacity: 0.5 },
                                ]}
                                disabled={!isOnline || isProcessing}
                                onPress={() => processPendingScanMutation.mutate(item)}
                                activeOpacity={0.85}>
                                <Text style={styles.queueDetectNowBtnText}>{t.detectNowBtn}</Text>
                              </TouchableOpacity>
                            )}

                            <TouchableOpacity
                              style={styles.queueDeleteBtn}
                              onPress={() => removePendingScanMutation.mutate(item.id)}
                              activeOpacity={0.8}>
                              <Ionicons name="trash-outline" size={15} color="#DC2626" />
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      )}

      {BlurCheckerBridge}
    </SafeAreaView>
  );
}

const CORNER_SIZE = 28;
const CORNER_THICKNESS = 3;

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#000000',
  },
  cameraContainer: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: '#000000',
  },

  // Web Fallback
  webFallbackContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F172A',
    padding: 24,
  },
  webFallbackTitle: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 18,
    marginTop: 14,
  },
  webFallbackSubtitle: {
    fontFamily: FontFamily.medium,
    color: '#94A3B8',
    fontSize: 12.5,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 320,
  },
  webPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16A34A',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radius.md,
    marginTop: 20,
  },
  webPickBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 13,
  },

  // ─── Top Bar ─────────────────────────────────────────────────────────────
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    zIndex: 20,
  },
  iconCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    gap: 6,
  },
  fieldTagDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#16A34A',
  },
  fieldTagText: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    fontSize: 12,
  },
  serverStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.full,
    gap: 5,
  },
  serverOnline: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  serverOffline: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  serverDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dotGreen: {
    backgroundColor: '#10B981',
  },
  dotAmber: {
    backgroundColor: '#EF4444',
  },
  serverStatusText: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
    color: '#FFFFFF',
  },
  latencySubText: {
    fontFamily: FontFamily.medium,
    fontSize: 8.5,
    color: '#86EFAC',
  },
  audioPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(220, 252, 231, 0.95)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
    gap: 4,
  },
  audioPillBtnActive: {
    backgroundColor: '#15803D',
  },
  audioPillText: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    color: '#15803D',
  },
  audioPillTextActive: {
    color: '#FFFFFF',
  },

  // ─── Center Framing Guide ────────────────────────────────────────────────
  frameContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  frameBox: {
    width: 250,
    height: 250,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  frameBoxGood: {
    shadowColor: '#22C55E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 10,
  },
  corner: {
    position: 'absolute',
    width: CORNER_SIZE,
    height: CORNER_SIZE,
    borderColor: 'rgba(255,255,255,0.7)',
  },
  cornerGood: {
    borderColor: '#22C55E',
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: CORNER_THICKNESS,
    borderLeftWidth: CORNER_THICKNESS,
    borderTopLeftRadius: 6,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: CORNER_THICKNESS,
    borderRightWidth: CORNER_THICKNESS,
    borderTopRightRadius: 6,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: CORNER_THICKNESS,
    borderLeftWidth: CORNER_THICKNESS,
    borderBottomLeftRadius: 6,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: CORNER_THICKNESS,
    borderRightWidth: CORNER_THICKNESS,
    borderBottomRightRadius: 6,
  },
  crosshairH: {
    position: 'absolute',
    width: 20,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  crosshairV: {
    position: 'absolute',
    width: 1,
    height: 20,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  crosshairGood: {
    backgroundColor: '#22C55E',
  },

  // Guidance Pill
  guidePill: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  guidePillGood: {
    backgroundColor: '#16A34A',
  },
  guidePillWarning: {
    backgroundColor: '#D97706',
  },
  guidePillText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },

  // Angle Badge
  angleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  angleBadgeGood: {
    backgroundColor: 'rgba(22, 163, 74, 0.3)',
    borderWidth: 1,
    borderColor: '#22C55E',
  },
  angleBadgeWarning: {
    backgroundColor: 'rgba(217, 119, 6, 0.3)',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  angleBadgeText: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  motionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  motionBadgeSteady: {
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.7)',
  },
  motionBadgeShaky: {
    backgroundColor: 'rgba(220, 38, 38, 0.55)',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  motionBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10.5,
    color: '#FFFFFF',
  },

  // ─── Bottom Area ─────────────────────────────────────────────────────────
  bottomArea: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
    alignItems: 'center',
    zIndex: 20,
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: 10,
  },
  sideControlBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 70,
  },
  sideControlText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    color: '#FFFFFF',
    marginTop: 4,
    textAlign: 'center',
  },
  shutterOuter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 4,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuterGood: {
    borderColor: '#22C55E',
    shadowColor: '#22C55E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 16,
    elevation: 6,
  },
  shutterInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#16A34A',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.30)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInnerGood: {
    backgroundColor: '#22C55E',
  },
  rightControlsCol: {
    width: 96,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  miniToolBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniToolBtnActive: {
    backgroundColor: '#EAB308',
  },
  shutterHint: {
    fontFamily: FontFamily.medium,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 14,
  },

  // ─── Modal Sheet (AI Result) ─────────────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    paddingHorizontal: Spacing.lg,
    paddingTop: 12,
  },
  modalHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  modalSubtitle: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    fontSize: 11,
    marginTop: 1,
  },
  modalCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Inference Loader
  inferenceLoadingBox: {
    paddingVertical: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 16,
    color: '#0F172A',
    marginTop: 16,
  },
  loadingSubtitle: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 280,
  },

  // Error state
  errorContainer: {
    paddingVertical: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  errorTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 16,
    color: '#991B1B',
  },
  errorDesc: {
    fontFamily: FontFamily.medium,
    fontSize: 12.5,
    color: '#475569',
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 20,
  },
  errorTargetUrl: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 8,
  },
  errorActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16A34A',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: Radius.md,
  },
  retryBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 12.5,
  },
  configServerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#16A34A',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.md,
  },
  configServerBtnText: {
    fontFamily: FontFamily.bold,
    color: '#16A34A',
    fontSize: 12.5,
  },

  // Result Image Preview
  resultImageWrap: {
    height: 150,
    borderRadius: Radius.md,
    overflow: 'hidden',
    marginTop: 14,
    position: 'relative',
  },
  resultImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  resultImageTag: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  resultImageTagText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 10,
  },
  resultImageBlurBadgePass: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(22, 163, 74, 0.9)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  resultImageBlurBadgeFail: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(220, 38, 38, 0.92)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },

  // Blur Check Warning & Result Summary
  blurWarningCard: {
    backgroundColor: '#FEF2F2',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 16,
    marginTop: 12,
    alignItems: 'center',
  },
  blurWarningIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  blurWarningTitleText: {
    fontFamily: FontFamily.bold,
    color: '#991B1B',
    textAlign: 'center',
  },
  blurWarningDescText: {
    fontFamily: FontFamily.medium,
    color: '#475569',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  blurMetricsGrid: {
    width: '100%',
    gap: 8,
    marginTop: 14,
  },
  blurMetricRow: {
    flexDirection: 'row',
    gap: 8,
  },
  blurMetricBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  blurMetricLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#64748B',
  },
  blurMetricValue: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    color: '#0F172A',
    marginTop: 2,
  },
  blurActionsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 16,
  },
  blurRetakePrimaryBtn: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 11,
    borderRadius: Radius.md,
  },
  blurRetakePrimaryText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 13,
  },
  blurOverrideBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingVertical: 11,
    borderRadius: Radius.md,
  },
  blurOverrideText: {
    fontFamily: FontFamily.bold,
    color: '#475569',
    fontSize: 12.5,
  },
  blurCheckResultCard: {
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 10,
  },
  blurCheckResultSharp: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  blurCheckResultBlurry: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  blurCheckResultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  blurCheckResultStatus: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
  },
  blurCheckResultMeta: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
  },

  // Detected Stage Banner Card
  stageBannerCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    padding: 14,
    marginTop: 12,
  },
  stageBannerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  confidenceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
    borderWidth: 1,
    gap: 5,
  },
  confDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  confidenceBadgeText: {
    ...MetricNumberStyle,
    fontSize: 12,
  },
  stageIndexPill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  stageIndexText: {
    fontFamily: FontFamily.bold,
    fontSize: 11,
    color: '#334155',
  },
  stageHeadingText: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    marginTop: 8,
  },
  stageObjectiveText: {
    fontFamily: FontFamily.medium,
    color: '#475569',
    marginTop: 4,
    lineHeight: 18,
  },
  telemetryRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  telemetryText: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#64748B',
  },

  // Sections
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    padding: 12,
    marginTop: 12,
  },
  sectionHeading: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    color: '#0F172A',
    marginBottom: 8,
  },

  // Probabilities
  probRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  probLabel: {
    width: 90,
    fontFamily: FontFamily.medium,
    fontSize: 11.5,
    color: '#64748B',
  },
  probLabelWinner: {
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  probBarTrack: {
    flex: 1,
    height: 7,
    backgroundColor: '#F1F5F9',
    borderRadius: 4,
    overflow: 'hidden',
    marginHorizontal: 8,
  },
  probBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  probVal: {
    width: 42,
    textAlign: 'right',
    fontFamily: FontFamily.semiBold,
    fontVariant: ['tabular-nums'],
    fontSize: 11.5,
    color: '#64748B',
  },
  probValWinner: {
    ...MetricNumberStyle,
    fontSize: 12,
    color: '#16A34A',
  },

  // Advisory Items
  advisoryHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  miniAudioBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
    gap: 4,
  },
  miniAudioBtnActive: {
    backgroundColor: '#16A34A',
  },
  miniAudioBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 10,
    color: '#15803D',
  },
  miniAudioBtnTextActive: {
    color: '#FFFFFF',
  },
  advisoryItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginVertical: 5,
  },
  advisoryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 5,
    marginRight: 8,
  },
  advisoryItemTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#0F172A',
  },
  advisoryItemBody: {
    fontFamily: FontFamily.medium,
    fontSize: 11.5,
    color: '#475569',
    lineHeight: 16,
    marginTop: 1,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 8,
    borderRadius: 6,
    marginTop: 8,
  },
  alertText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#991B1B',
    flex: 1,
    lineHeight: 15,
  },

  // Buttons in Modal
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  saveObservationBtn: {
    flex: 2,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 14,
    borderRadius: Radius.md,
    ...PrimaryButtonShadow,
  },
  saveObservationBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 13.5,
  },
  retakeBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    borderRadius: Radius.md,
  },
  retakeBtnText: {
    fontFamily: FontFamily.bold,
    color: '#475569',
    fontSize: 12.5,
  },

  // ─── Server Configuration Modal ──────────────────────────────────────────
  settingsModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  settingsModalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    padding: 18,
    width: '100%',
    maxWidth: 420,
  },
  settingsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  settingsTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 15,
    color: '#0F172A',
  },
  settingsInputLabel: {
    fontFamily: FontFamily.bold,
    fontSize: 11.5,
    color: '#475569',
    marginBottom: 6,
  },
  serverTextInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
    marginBottom: 14,
  },
  settingsActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
  },
  settingsTestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#16A34A',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: Radius.sm,
  },
  settingsTestBtnText: {
    fontFamily: FontFamily.bold,
    color: '#15803D',
    fontSize: 12,
  },
  testResultBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: Radius.sm,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  testResultOnline: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  testResultOffline: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  testResultText: {
    flex: 1,
    fontFamily: FontFamily.semiBold,
    fontSize: 11.5,
  },
  settingsSaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16A34A',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.sm,
  },
  settingsSaveBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 12,
  },

  // ─── Permission Prompt ───────────────────────────────────────────────────
  permissionSafeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  permissionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.xl,
    padding: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 360,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  permissionIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  permissionTitle: {
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
  },
  permissionDesc: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  grantPermBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    width: '100%',
    paddingVertical: 12,
    borderRadius: Radius.md,
    marginBottom: 10,
  },
  grantPermBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 14,
  },
  permGalleryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#16A34A',
    width: '100%',
    paddingVertical: 11,
    borderRadius: Radius.md,
    marginBottom: 10,
  },
  permGalleryBtnText: {
    fontFamily: FontFamily.bold,
    color: '#16A34A',
    fontSize: 13.5,
  },
  permBackBtn: {
    paddingVertical: 8,
  },
  permBackBtnText: {
    fontFamily: FontFamily.medium,
    color: '#64748B',
    fontSize: 12.5,
  },
  rejectedCard: {
    backgroundColor: '#FEF2F2',
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: '#FECACA',
    padding: 18,
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  rejectedIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectedTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 17,
    color: '#991B1B',
    textAlign: 'center',
  },
  rejectedBody: {
    fontFamily: FontFamily.regular,
    fontSize: 13.5,
    lineHeight: 20,
    color: '#7F1D1D',
    textAlign: 'center',
  },
  rejectedTipsBox: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 6,
    marginTop: 4,
  },
  rejectedTipsHeader: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    color: '#0F172A',
    marginBottom: 2,
  },
  rejectedTipLine: {
    fontFamily: FontFamily.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#475569',
  },
  rejectedRetakeBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#DC2626',
    minHeight: 48,
    borderRadius: Radius.md,
    marginTop: 6,
  },
  rejectedRetakeBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  fieldPickerCard: {
    width: '90%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.xl,
    padding: 18,
    gap: 10,
  },
  fieldPickerSub: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    color: '#64748B',
    marginTop: -4,
  },
  fieldPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    marginBottom: 8,
  },
  fieldPickerRowActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
  },
  fieldPickerName: {
    fontFamily: FontFamily.bold,
    fontSize: 14,
    color: '#0F172A',
  },
  fieldPickerMeta: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  fieldPickerEmpty: {
    alignItems: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  fieldPickerEmptyText: {
    fontFamily: FontFamily.regular,
    fontSize: 13,
    lineHeight: 19,
    color: '#475569',
    textAlign: 'center',
  },
  fieldPickerGoHomeBtn: {
    marginTop: 4,
    backgroundColor: '#16A34A',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  fieldPickerGoHomeText: {
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
    color: '#FFFFFF',
  },

  // ─── Floating Offline Queue Banner (Camera Screen) ───────────────────────
  queueBannerContainer: {
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    marginBottom: 8,
    zIndex: 20,
  },
  queueBannerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.full,
    maxWidth: '92%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  queueBannerReady: {
    backgroundColor: '#16A34A',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  queueBannerPending: {
    backgroundColor: 'rgba(180, 83, 9, 0.92)',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  queueBannerText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#FFFFFF',
    flexShrink: 1,
  },

  // ─── Pre-Detection Photo Review Sheet ────────────────────────────────────
  reviewImageWrap: {
    height: 220,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    marginTop: 14,
    position: 'relative',
    backgroundColor: '#0F172A',
  },
  reviewImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  reviewImageAngleTag: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  reviewBadgeGood: {
    backgroundColor: 'rgba(22, 163, 74, 0.92)',
  },
  reviewBadgeWarn: {
    backgroundColor: 'rgba(217, 119, 6, 0.92)',
  },
  reviewBadgeNeutral: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
  },
  reviewChecklistCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginTop: 12,
    gap: 10,
  },
  reviewChecklistTitle: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    color: '#0F172A',
  },
  qualityIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  qualityRowPass: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  qualityRowWarn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  qualityRowFail: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  qualityRowNeutral: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
  },
  qualityIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityIconPass: {
    backgroundColor: '#DCFCE7',
  },
  qualityIconWarn: {
    backgroundColor: '#FEF3C7',
  },
  qualityIconFail: {
    backgroundColor: '#FEE2E2',
  },
  qualityIconNeutral: {
    backgroundColor: '#F1F5F9',
  },
  qualityRowLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    color: '#64748B',
  },
  qualityRowValue: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    marginTop: 1,
  },
  qualityRowMeta: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 2,
  },
  reviewOfflineBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: Radius.md,
    padding: 10,
    marginTop: 12,
  },
  reviewOfflineBannerText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#92400E',
  },
  reviewActionsCol: {
    gap: 10,
    marginTop: 14,
  },
  detectPrimaryBtn: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: Radius.md,
    ...PrimaryButtonShadow,
  },
  detectWarnBtn: {
    backgroundColor: '#D97706',
  },
  detectPrimaryBtnText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
    fontSize: 14,
  },
  reviewRetakeBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: Radius.md,
    paddingVertical: 10,
  },
  reviewRetakeBtnText: {
    fontFamily: FontFamily.bold,
    color: '#475569',
    fontSize: 13,
  },

  // ─── Offline Auto-Saved Confirmation Card ────────────────────────────────
  offlineSavedCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 16,
    marginTop: 12,
    alignItems: 'center',
  },
  offlineSavedIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  offlineSavedTitle: {
    fontFamily: FontFamily.bold,
    color: '#92400E',
    textAlign: 'center',
  },
  offlineSavedDesc: {
    fontFamily: FontFamily.medium,
    color: '#475569',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  offlineSavedErrorNote: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 8,
  },
  offlineBottomActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 12,
  },
  offlineViewQueueBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  offlineViewQueueBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#0F172A',
  },
  offlineDoneBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  offlineDoneBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: '#475569',
  },

  // ─── Offline Saved Scans Queue Modal ─────────────────────────────────────
  queueSyncAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 10,
    borderRadius: Radius.md,
    marginTop: 12,
  },
  queueSyncAllBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 12.5,
    color: '#FFFFFF',
  },
  queueEmptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 8,
  },
  queueEmptyText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    color: '#64748B',
  },
  queueItemCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
  },
  queueItemCardReady: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  queueItemThumb: {
    width: 78,
    height: 92,
    borderRadius: Radius.sm,
    backgroundColor: '#E2E8F0',
  },
  queueItemTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  queueItemField: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
    color: '#0F172A',
    flex: 1,
  },
  queueItemTime: {
    fontFamily: FontFamily.medium,
    fontSize: 10.5,
    color: '#64748B',
  },
  queueItemMeta: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: '#475569',
  },
  queueItemFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  queueStatusBadgeReady: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  queueStatusTextReady: {
    fontFamily: FontFamily.bold,
    fontSize: 10.5,
    color: '#15803D',
  },
  queueStatusBadgePending: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  queueStatusTextPending: {
    fontFamily: FontFamily.bold,
    fontSize: 10.5,
    color: '#B45309',
  },
  queueStatusBadgeSyncing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  queueStatusTextSyncing: {
    fontFamily: FontFamily.bold,
    fontSize: 10.5,
    color: '#0369A1',
  },
  queueStatusBadgeFailed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  queueStatusTextFailed: {
    fontFamily: FontFamily.bold,
    fontSize: 10.5,
    color: '#B91C1C',
  },
  queueItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  queueViewResultBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 7,
    borderRadius: Radius.sm,
  },
  queueViewResultBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },
  queueDetectNowBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F172A',
    paddingVertical: 7,
    borderRadius: Radius.sm,
  },
  queueDetectNowBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },
  queueDeleteBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
