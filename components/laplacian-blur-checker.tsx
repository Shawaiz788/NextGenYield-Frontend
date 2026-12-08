import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { logger } from '@/services/logger';

export const BLUR_VARIANCE_THRESHOLD = 100;
export const SHARP_VARIANCE_THRESHOLD = 180;
const BLUR_ANALYSIS_SIZE = 256;
const BRIDGE_TIMEOUT_MS = 4500;
const CHUNK_SIZE = 65536; // 64 KB per postMessage chunk to stay safely under native bridge limits

export interface LaplacianBlurResult {
  laplacianVariance: number;
  sharpnessScore: number; // 0 to 100
  isBlurry: boolean;
  qualityLabel: 'sharp' | 'acceptable' | 'blurry';
  threshold: number;
}

/**
 * Classifies a 2D Laplacian variance value into sharpness status and a 0-100 score.
 */
export function classifyLaplacianVariance(
  variance: number,
  threshold: number = BLUR_VARIANCE_THRESHOLD
): LaplacianBlurResult {
  const safeVariance = Number.isFinite(variance) ? Math.max(0, variance) : 0;
  const roundedVariance = Math.round(safeVariance * 100) / 100;

  let sharpnessScore: number;
  if (safeVariance < threshold) {
    sharpnessScore = (safeVariance / threshold) * 55;
  } else {
    sharpnessScore = 55 + ((safeVariance - threshold) / 250) * 45;
  }
  const clampedScore = Math.round(Math.min(100, Math.max(0, sharpnessScore)));

  const isBlurry = safeVariance < threshold;
  const qualityLabel: LaplacianBlurResult['qualityLabel'] = isBlurry
    ? 'blurry'
    : safeVariance >= SHARP_VARIANCE_THRESHOLD
    ? 'sharp'
    : 'acceptable';

  return {
    laplacianVariance: roundedVariance,
    sharpnessScore: clampedScore,
    isBlurry,
    qualityLabel,
    threshold,
  };
}

function getMimeFromUri(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

interface ResolvedImagePayload {
  base64: string;
  mime: string;
}

function parseDataUri(dataUri: string, fallbackMime: string): ResolvedImagePayload {
  const commaIdx = dataUri.indexOf(',');
  if (dataUri.startsWith('data:') && commaIdx !== -1) {
    const header = dataUri.slice(5, commaIdx);
    const semiIdx = header.indexOf(';');
    const mime = semiIdx !== -1 ? header.slice(0, semiIdx) : header;
    return {
      mime: mime || fallbackMime,
      base64: dataUri.slice(commaIdx + 1).replace(/\s+/g, ''),
    };
  }
  return {
    mime: fallbackMime,
    base64: dataUri.replace(/\s+/g, ''),
  };
}

async function resolveImagePayload(
  imageUri: string,
  base64?: string | null
): Promise<ResolvedImagePayload> {
  const fallbackMime = getMimeFromUri(imageUri);

  if (imageUri.startsWith('data:')) {
    return parseDataUri(imageUri, fallbackMime);
  }
  if (base64 && base64.length > 0) {
    if (base64.startsWith('data:')) {
      return parseDataUri(base64, fallbackMime);
    }
    return {
      mime: fallbackMime,
      base64: base64.replace(/\s+/g, ''),
    };
  }

  // Fallback for local URIs / blob URLs when base64 is not supplied
  const response = await fetch(imageUri);
  const blob = await response.blob();
  const dataUri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode image as data URL'));
      }
    };
    reader.onerror = () => reject(new Error('FileReader error while reading image'));
    reader.readAsDataURL(blob);
  });

  return parseDataUri(dataUri, blob.type || fallbackMime);
}

/**
 * Self-contained HTML5 Canvas 2D Laplacian analyzer shared across Web iframe and Native WebView.
 * Converts base64 to Blob + ObjectURL to bypass Chromium/Android WebView's ~2MB data: URL limit.
 */
const LAPLACIAN_ANALYZER_HTML = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body>
<script>
(function () {
  var SIZE = ${BLUR_ANALYSIS_SIZE};
  var buffers = {};

  function sendToHost(payload) {
    var json = JSON.stringify(payload);
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(json);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage(json, '*');
    }
  }

  function computeVarianceFromRgba(rgba, width, height) {
    var totalPixels = width * height;
    var gray = new Float32Array(totalPixels);

    for (var i = 0; i < totalPixels; i++) {
      var off = i * 4;
      gray[i] = 0.299 * rgba[off] + 0.587 * rgba[off + 1] + 0.114 * rgba[off + 2];
    }

    var interiorW = width - 2;
    var interiorH = height - 2;
    var interiorCount = interiorW * interiorH;
    if (interiorCount <= 0) return 0;

    var lapValues = new Float32Array(interiorCount);
    var sum = 0;
    var idx = 0;

    // 3x3 Discrete Laplacian kernel: [0, 1, 0; 1, -4, 1; 0, 1, 0]
    for (var y = 1; y < height - 1; y++) {
      var row = y * width;
      for (var x = 1; x < width - 1; x++) {
        var pos = row + x;
        var lap =
          gray[pos - width] +
          gray[pos + width] +
          gray[pos - 1] +
          gray[pos + 1] -
          4 * gray[pos];
        lapValues[idx++] = lap;
        sum += lap;
      }
    }

    var mean = sum / interiorCount;
    var sqDiffSum = 0;
    for (var j = 0; j < interiorCount; j++) {
      var diff = lapValues[j] - mean;
      sqDiffSum += diff * diff;
    }

    return sqDiffSum / interiorCount;
  }

  function base64ToBlob(b64, mime) {
    // Decode in slices so atob never hits memory spikes on large high-res camera photos
    var sliceSize = 32768;
    var byteArrays = [];
    for (var offset = 0; offset < b64.length; offset += sliceSize) {
      var slice = b64.slice(offset, offset + sliceSize);
      var byteChars = atob(slice);
      var byteNumbers = new Uint8Array(byteChars.length);
      for (var i = 0; i < byteChars.length; i++) {
        byteNumbers[i] = byteChars.charCodeAt(i);
      }
      byteArrays.push(byteNumbers);
    }
    return new Blob(byteArrays, { type: mime || 'image/jpeg' });
  }

  function analyzeDrawable(requestId, drawable, cleanup) {
    try {
      var canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        throw new Error('2D canvas context unavailable');
      }
      ctx.drawImage(drawable, 0, 0, SIZE, SIZE);
      var imageData = ctx.getImageData(0, 0, SIZE, SIZE);
      var variance = computeVarianceFromRgba(imageData.data, SIZE, SIZE);
      canvas.width = 0;
      canvas.height = 0;
      if (cleanup) cleanup();
      sendToHost({ type: 'blur_result', id: requestId, variance: variance });
    } catch (err) {
      if (cleanup) cleanup();
      sendToHost({
        type: 'blur_result',
        id: requestId,
        error: (err && err.message) ? err.message : 'Canvas analysis failed',
      });
    }
  }

  function analyzeBase64(requestId, b64, mime) {
    var blob;
    try {
      blob = base64ToBlob(b64, mime);
    } catch (err) {
      sendToHost({
        type: 'blur_result',
        id: requestId,
        error: 'Base64 decode failed: ' + ((err && err.message) ? err.message : 'unknown'),
      });
      return;
    }

    var diag = 'mime=' + mime + ' b64Len=' + b64.length + ' blobSize=' + blob.size + ' head=' + b64.slice(0, 12) + ' origin=' + window.location.origin;

    function fallbackViaImage(bitmapErr) {
      var objectUrl = null;
      try {
        objectUrl = URL.createObjectURL(blob);
      } catch (e) {
        sendToHost({
          type: 'blur_result',
          id: requestId,
          error: 'createObjectURL failed (' + diag + '): ' + (e && e.message ? e.message : 'unknown'),
        });
        return;
      }

      var img = new Image();
      img.onload = function () {
        analyzeDrawable(requestId, img, function () {
          img.src = '';
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        });
      };
      img.onerror = function () {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        sendToHost({
          type: 'blur_result',
          id: requestId,
          error: 'Image decode error in canvas bridge (' + diag + (bitmapErr ? '; bitmapErr=' + bitmapErr : '') + ')',
        });
      };
      img.src = objectUrl;
    }

    if (typeof createImageBitmap === 'function') {
      createImageBitmap(blob)
        .then(function (bitmap) {
          analyzeDrawable(requestId, bitmap, function () {
            if (bitmap && typeof bitmap.close === 'function') bitmap.close();
          });
        })
        .catch(function (err) {
          fallbackViaImage(err && err.message ? err.message : String(err));
        });
      return;
    }

    fallbackViaImage('no createImageBitmap');
  }

  function handleMessage(event) {
    try {
      var msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (!msg || !msg.type || !msg.id) return;

      if (msg.type === 'start') {
        buffers[msg.id] = { mime: msg.mime || 'image/jpeg', chunks: [] };
      } else if (msg.type === 'chunk') {
        if (buffers[msg.id] && typeof msg.data === 'string') {
          buffers[msg.id].chunks.push(msg.data);
        }
      } else if (msg.type === 'end') {
        var entry = buffers[msg.id];
        delete buffers[msg.id];
        if (!entry || entry.chunks.length === 0) {
          sendToHost({ type: 'blur_result', id: msg.id, error: 'Empty image payload in bridge' });
          return;
        }
        analyzeBase64(msg.id, entry.chunks.join(''), entry.mime);
      } else if (msg.type === 'analyze_b64' && msg.b64) {
        analyzeBase64(msg.id, msg.b64, msg.mime || 'image/jpeg');
      }
    } catch (err) {
      // Ignore unrelated window messages
    }
  }

  window.addEventListener('message', handleMessage);
  document.addEventListener('message', handleMessage);

  sendToHost({ type: 'blur_bridge_ready' });
})();
</script>
</body>
</html>`;

interface PendingRequest {
  resolve: (result: LaplacianBlurResult | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Hook providing an off-screen HTML5 Canvas Laplacian blur checker and its hidden bridge element.
 */
export function useLaplacianBlurChecker() {
  const webViewRef = useRef<WebView>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const isBridgeReadyRef = useRef<boolean>(false);
  const pendingRef = useRef<Map<string, PendingRequest>>(new Map());
  const requestSeqRef = useRef<number>(0);

  const settleRequest = useCallback(
    (id: string, result: LaplacianBlurResult | null) => {
      const pending = pendingRef.current.get(id);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingRef.current.delete(id);
      pending.resolve(result);
    },
    []
  );

  const handleRawBridgePayload = useCallback(
    (rawData: string) => {
      try {
        const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
        if (!parsed || typeof parsed !== 'object') return;

        if (parsed.type === 'blur_bridge_ready') {
          isBridgeReadyRef.current = true;
          return;
        }

        if (parsed.type === 'blur_result' && parsed.id) {
          if (parsed.error || typeof parsed.variance !== 'number') {
            logger.warn('[NextGenYield:BlurCheck]', 'Bridge returned error:', parsed.error);
            settleRequest(parsed.id, null);
            return;
          }

          const evaluation = classifyLaplacianVariance(parsed.variance);
          logger.info('[NextGenYield:BlurCheck]', {
            laplacianVariance: evaluation.laplacianVariance,
            sharpnessScore: evaluation.sharpnessScore,
            isBlurry: evaluation.isBlurry,
            qualityLabel: evaluation.qualityLabel,
          });
          settleRequest(parsed.id, evaluation);
        }
      } catch {
        // Ignore unrelated window messages on Web
      }
    },
    [settleRequest]
  );

  // Listen for iframe messages on Web
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const onWindowMessage = (event: MessageEvent) => {
      handleRawBridgePayload(event.data);
    };

    window.addEventListener('message', onWindowMessage);
    return () => window.removeEventListener('message', onWindowMessage);
  }, [handleRawBridgePayload]);

  // Cleanup any dangling timeouts on unmount
  useEffect(() => {
    const pendingMap = pendingRef.current;
    return () => {
      pendingMap.forEach((entry) => clearTimeout(entry.timer));
      pendingMap.clear();
    };
  }, []);

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      handleRawBridgePayload(event.nativeEvent.data);
    },
    [handleRawBridgePayload]
  );

  const checkBlur = useCallback(
    async (
      imageUri: string,
      base64?: string | null
    ): Promise<LaplacianBlurResult | null> => {
      const requestId = `blur_${Date.now()}_${++requestSeqRef.current}`;

      let payload: ResolvedImagePayload;
      try {
        payload = await resolveImagePayload(imageUri, base64);
      } catch (err: any) {
        logger.warn(
          '[NextGenYield:BlurCheck]',
          'Could not read image data for blur check:',
          err?.message || err
        );
        return null;
      }

      // If the hidden WebView/iframe is still initializing, wait briefly for ready signal
      if (!isBridgeReadyRef.current) {
        await new Promise<void>((r) => {
          const started = Date.now();
          const poll = setInterval(() => {
            if (isBridgeReadyRef.current || Date.now() - started >= 800) {
              clearInterval(poll);
              r();
            }
          }, 50);
        });
      }

      return new Promise<LaplacianBlurResult | null>((resolve) => {
        const timer = setTimeout(() => {
          logger.warn('[NextGenYield:BlurCheck]', `Timed out after ${BRIDGE_TIMEOUT_MS}ms`);
          settleRequest(requestId, null);
        }, BRIDGE_TIMEOUT_MS);

        pendingRef.current.set(requestId, { resolve, timer });

        if (Platform.OS === 'web') {
          const targetWindow = iframeRef.current?.contentWindow;
          if (!targetWindow) {
            logger.warn('[NextGenYield:BlurCheck]', 'Web iframe bridge not ready');
            settleRequest(requestId, null);
            return;
          }
          targetWindow.postMessage(
            JSON.stringify({
              type: 'analyze_b64',
              id: requestId,
              b64: payload.base64,
              mime: payload.mime,
            }),
            '*'
          );
          return;
        }

        const webView = webViewRef.current;
        if (!webView) {
          logger.warn('[NextGenYield:BlurCheck]', 'Native WebView bridge not mounted');
          settleRequest(requestId, null);
          return;
        }

        webView.postMessage(
          JSON.stringify({ type: 'start', id: requestId, mime: payload.mime })
        );
        for (let offset = 0; offset < payload.base64.length; offset += CHUNK_SIZE) {
          const slice = payload.base64.slice(offset, offset + CHUNK_SIZE);
          webView.postMessage(
            JSON.stringify({ type: 'chunk', id: requestId, data: slice })
          );
        }
        webView.postMessage(JSON.stringify({ type: 'end', id: requestId }));
      });
    },
    [settleRequest]
  );

  const BlurCheckerBridge = useMemo(() => {
    if (Platform.OS === 'web') {
      return (
        <View style={styles.hiddenContainer} pointerEvents="none">
          <iframe
            ref={iframeRef}
            srcDoc={LAPLACIAN_ANALYZER_HTML}
            style={{ width: 1, height: 1, border: 'none', opacity: 0 }}
            title="Laplacian Blur Analyzer"
          />
        </View>
      );
    }

    return (
      <View style={styles.hiddenContainer} pointerEvents="none">
        <WebView
          ref={webViewRef}
          originWhitelist={['*']}
          source={{ html: LAPLACIAN_ANALYZER_HTML, baseUrl: 'https://localhost' }}
          onMessage={handleWebViewMessage}
          javaScriptEnabled={true}
          domStorageEnabled={false}
          style={styles.hiddenWebView}
        />
      </View>
    );
  }, [handleWebViewMessage]);

  return {
    checkBlur,
    BlurCheckerBridge,
  };
}

const styles = StyleSheet.create({
  hiddenContainer: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    overflow: 'hidden',
    top: -10,
    left: -10,
    zIndex: -1,
  },
  hiddenWebView: {
    width: 1,
    height: 1,
    opacity: 0,
    backgroundColor: 'transparent',
  },
});
