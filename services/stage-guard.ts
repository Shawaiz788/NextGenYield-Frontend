import { AgronomicDecisionDTO } from './api-client';

export const STAGE_BOUNDARY_DAS = [35, 65, 85, 105, 125] as const;

export const STAGE_LABELS_EN = [
  'Tillering',
  'Jointing',
  'Booting',
  'Flowering',
  'Grain Filling',
  'Maturity',
] as const;

export const STAGE_LABELS_UR = [
  'شاخیں بننا',
  'گولی بننا',
  'گوبھ',
  'بور آنا',
  'دانہ بننا',
  'پکائی',
] as const;

export const MIN_VISION_CONFIDENCE = 0.65;
export const MAX_SCAN_AGE_DAYS = 10;

export function getExpectedStageFromDas(das: number): number {
  if (das <= 35) return 0;
  if (das <= 65) return 1;
  if (das <= 85) return 2;
  if (das <= 105) return 3;
  if (das <= 125) return 4;
  return 5;
}

export function getNextStageTransition(das: number): { nextBoundaryDas: number; daysUntil: number; nextStageIdx: number } | null {
  for (let i = 0; i < STAGE_BOUNDARY_DAS.length; i++) {
    const boundary = STAGE_BOUNDARY_DAS[i];
    if (das < boundary) {
      return {
        nextBoundaryDas: boundary,
        daysUntil: boundary - das,
        nextStageIdx: i + 1,
      };
    }
  }
  return null;
}

export interface ScanNeedEvaluation {
  isUsingEstimate: boolean;
  scanNeeded: boolean;
  urgency: 'high' | 'normal' | 'none';
  reasonEn: string;
  reasonUr: string;
  lastScanAgeDays: number | null;
  nextTransitionDays: number | null;
  nextTransitionStageNameEn: string | null;
  nextTransitionStageNameUr: string | null;
}

export function evaluateScanNeed(params: {
  isCycleActive: boolean;
  das: number;
  liveDecision?: AgronomicDecisionDTO | null;
  lastObservationCreatedAt?: string | null;
}): ScanNeedEvaluation {
  const { isCycleActive, das, liveDecision, lastObservationCreatedAt } = params;

  const nextTrans = getNextStageTransition(das);
  const nextTransitionDays = nextTrans ? nextTrans.daysUntil : null;
  const nextTransitionStageNameEn = nextTrans ? STAGE_LABELS_EN[nextTrans.nextStageIdx] : null;
  const nextTransitionStageNameUr = nextTrans ? STAGE_LABELS_UR[nextTrans.nextStageIdx] : null;

  if (!isCycleActive) {
    return {
      isUsingEstimate: false,
      scanNeeded: false,
      urgency: 'none',
      reasonEn: '',
      reasonUr: '',
      lastScanAgeDays: null,
      nextTransitionDays,
      nextTransitionStageNameEn,
      nextTransitionStageNameUr,
    };
  }

  let lastScanAgeDays: number | null = null;
  if (lastObservationCreatedAt) {
    const t = new Date(lastObservationCreatedAt).getTime();
    if (!isNaN(t)) {
      lastScanAgeDays = Math.max(0, Math.floor((Date.now() - t) / (1000 * 60 * 60 * 24)));
    }
  }

  const stageSource = liveDecision?.stage_fusion?.stage_source;
  const isVisionVerified =
    stageSource === 'vision_ai' ||
    (stageSource === undefined && lastScanAgeDays !== null && lastScanAgeDays <= MAX_SCAN_AGE_DAYS);
  const isUsingEstimate = !isVisionVerified;

  // Case 1: Never scanned yet
  if (lastScanAgeDays === null && stageSource !== 'vision_ai') {
    return {
      isUsingEstimate: true,
      scanNeeded: true,
      urgency: 'high',
      reasonEn:
        'No crop photo has been scanned yet. Take a quick photo so the AI model can confirm your exact wheat stage.',
      reasonUr:
        'ابھی تک فصل کی تصویر اسکین نہیں کی گئی۔ درست مرحلہ جاننے کے لیے کھیت کی تصویر لیں۔',
      lastScanAgeDays: null,
      nextTransitionDays,
      nextTransitionStageNameEn,
      nextTransitionStageNameUr,
    };
  }

  // Case 2: Scan is stale (> 10 days) or backend flagged rescan_prompted
  if (
    liveDecision?.stage_fusion?.rescan_prompted ||
    (lastScanAgeDays !== null && lastScanAgeDays > MAX_SCAN_AGE_DAYS)
  ) {
    return {
      isUsingEstimate: true,
      scanNeeded: true,
      urgency: 'high',
      reasonEn:
        lastScanAgeDays !== null && lastScanAgeDays > MAX_SCAN_AGE_DAYS
          ? `Last crop photo was ${lastScanAgeDays} days ago. Take a fresh photo to verify your current growth stage.`
          : 'Recent photo could not verify the stage. Please take a fresh crop photo so advice stays accurate.',
      reasonUr:
        lastScanAgeDays !== null && lastScanAgeDays > MAX_SCAN_AGE_DAYS
          ? `آخری تصویر ${lastScanAgeDays} دن پہلے لی گئی تھی۔ موجودہ مرحلے کی تصدیق کے لیے نئی تصویر لیں۔`
          : 'پچھلی تصویر سے مرحلے کی تصدیق نہ ہو سکی۔ درست مشورے کے لیے تازہ تصویر لیں۔',
      lastScanAgeDays,
      nextTransitionDays,
      nextTransitionStageNameEn,
      nextTransitionStageNameUr,
    };
  }

  // Case 3: Approaching or crossing a phenological stage boundary (±3 days) without a scan in the last 4 days
  const nearBoundary = STAGE_BOUNDARY_DAS.find((b) => Math.abs(das - b) <= 3);
  if (nearBoundary !== undefined && (lastScanAgeDays === null || lastScanAgeDays >= 4)) {
    const targetIdx = STAGE_BOUNDARY_DAS.indexOf(nearBoundary) + 1;
    const stageEn = STAGE_LABELS_EN[targetIdx] || 'next stage';
    const stageUr = STAGE_LABELS_UR[targetIdx] || 'اگلا مرحلہ';
    return {
      isUsingEstimate,
      scanNeeded: true,
      urgency: 'normal',
      reasonEn: `Your wheat is near the ${stageEn} stage (Day ${das}). Scan the canopy now to confirm the transition.`,
      reasonUr: `آپ کی گندم ${stageUr} مرحلے (دن ${das}) کے قریب ہے۔ تصدیق کے لیے فصل کی تصویر لیں۔`,
      lastScanAgeDays,
      nextTransitionDays,
      nextTransitionStageNameEn,
      nextTransitionStageNameUr,
    };
  }

  return {
    isUsingEstimate: false,
    scanNeeded: false,
    urgency: 'none',
    reasonEn: '',
    reasonUr: '',
    lastScanAgeDays,
    nextTransitionDays,
    nextTransitionStageNameEn,
    nextTransitionStageNameUr,
  };
}

export interface VisionValidationResult {
  isValid: boolean;
  rejectionCode?: 'low_confidence' | 'backward_regression' | 'stage_mismatch';
  titleEn?: string;
  titleUr?: string;
  messageEn?: string;
  messageUr?: string;
  expectedStageEn?: string;
  expectedStageUr?: string;
  predictedStageEn?: string;
  predictedStageUr?: string;
}

/**
 * Validates a ViT-B/14 vision prediction against crop biology and the field's sowing age (DAS)
 * so wrong / non-crop / mismatched predictions cannot be applied to the field cycle.
 */
export function validateVisionPrediction(params: {
  predictedStageIndex: number;
  confidence: number; // 0..1
  das: number | null;
  lastVerifiedStage: number | null;
  isCycleActive: boolean;
}): VisionValidationResult {
  const { predictedStageIndex, confidence, das, lastVerifiedStage, isCycleActive } = params;
  const normConf = confidence > 1 ? confidence / 100 : confidence;
  const predEn = STAGE_LABELS_EN[predictedStageIndex] || `Stage ${predictedStageIndex + 1}`;
  const predUr = STAGE_LABELS_UR[predictedStageIndex] || `مرحلہ ${predictedStageIndex + 1}`;

  // 1. Low confidence rejection
  if (normConf < MIN_VISION_CONFIDENCE) {
    return {
      isValid: false,
      rejectionCode: 'low_confidence',
      titleEn: 'Photo Unclear — Please Retake',
      titleUr: 'تصویر واضح نہیں — دوبارہ تصویر لیں',
      messageEn: `The AI model is only ${Math.round(normConf * 100)}% sure about this photo. To avoid applying the wrong stage, please retake a clearer photo of the wheat canopy.`,
      messageUr: `ماڈل اس تصویر پر صرف ${Math.round(normConf * 100)}% پراعتماد ہے۔ غلط مرحلہ درج ہونے سے بچنے کے لیے فصل کی واضح تصویر دوبارہ لیں۔`,
      predictedStageEn: predEn,
      predictedStageUr: predUr,
    };
  }

  // 2. Backward phenological regression check
  if (isCycleActive && lastVerifiedStage !== null && predictedStageIndex < lastVerifiedStage) {
    const prevEn = STAGE_LABELS_EN[lastVerifiedStage] || `Stage ${lastVerifiedStage + 1}`;
    const prevUr = STAGE_LABELS_UR[lastVerifiedStage] || `مرحلہ ${lastVerifiedStage + 1}`;
    return {
      isValid: false,
      rejectionCode: 'backward_regression',
      titleEn: 'Unexpected Stage — Please Retake',
      titleUr: 'غیر متوقع مرحلہ — دوبارہ تصویر لیں',
      messageEn: `This photo looks like ${predEn}, but your field was already verified at ${prevEn}. Wheat cannot move backward in growth stage. Please retake a photo of the main canopy.`,
      messageUr: `اس تصویر میں ${predUr} نظر آ رہا ہے، جبکہ آپ کا کھیت پہلے ہی ${prevUr} مرحلے پر تصدیق ہو چکا ہے۔ براہ کرم فصل کی تازہ تصویر دوبارہ لیں۔`,
      expectedStageEn: prevEn,
      expectedStageUr: prevUr,
      predictedStageEn: predEn,
      predictedStageUr: predUr,
    };
  }

  // 3. Large mismatch vs. sowing date / DAS expectation (more than 1 stage off)
  if (isCycleActive && das !== null && das > 0) {
    const expectedIdx = getExpectedStageFromDas(das);
    if (Math.abs(predictedStageIndex - expectedIdx) >= 2) {
      const expEn = STAGE_LABELS_EN[expectedIdx];
      const expUr = STAGE_LABELS_UR[expectedIdx];
      return {
        isValid: false,
        rejectionCode: 'stage_mismatch',
        titleEn: 'Stage Does Not Match Crop Age',
        titleUr: 'مرحلہ فصل کی عمر سے مطابقت نہیں رکھتا',
        messageEn: `Your field is on Day ${das} (expected around ${expEn}), but this photo was detected as ${predEn}. This usually happens if the photo isn't of wheat or is too close/far. Please retake a clear canopy photo.`,
        messageUr: `آپ کی فصل دن ${das} پر ہے (متوقع مرحلہ: ${expUr})، لیکن تصویر میں ${predUr} ظاہر ہوا۔ براہ کرم گندم کی فصل کی واضح تصویر دوبارہ لیں۔`,
        expectedStageEn: expEn,
        expectedStageUr: expUr,
        predictedStageEn: predEn,
        predictedStageUr: predUr,
      };
    }
  }

  return {
    isValid: true,
    predictedStageEn: predEn,
    predictedStageUr: predUr,
  };
}
