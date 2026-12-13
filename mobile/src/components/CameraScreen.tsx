import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Platform,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { scanPagePhoto } from '../services/api';
import { ScannedQuestionResult, ScanPageResponse } from '../types/api';

const TARGET_SCAN_ROUNDS = 3;

interface CameraScreenProps {
  anketNo: number;
  pageNo: 1 | 2;
  processing: boolean;
  torchEnabled: boolean;
  onToggleTorch: () => void;
  onLiveScanComplete: (fusedResponse: ScanPageResponse) => void;
  onCapturePhoto: (photoUri: string, photoBase64?: string) => void;
  onUseSamplePage: () => void;
  onCancel: () => void;
}

interface QuestionVoteHistory {
  totalScans: number;
  confidentVotes: Record<string, number>;
  allVotes: Record<string, number>;
  bestResultByOption: Record<string, ScannedQuestionResult>;
  latestResult: ScannedQuestionResult;
}

/**
 * Multi-scan consensus that respects backend OMR engine & adaptive recovery results:
 * - Tracks confident votes from the backend across scans.
 * - If a question is read confidently on a scan (and no other option has equal confident votes), it is marked Confident (Doğru).
 * - If a question was never read confidently across scans (blank / double_mark / low_confidence) or has tied conflicting confident votes, it stays needs_review=true.
 */
function accumulateMultiScanConsensus(
  historyMap: Record<number, QuestionVoteHistory>,
  prevBestResponse: ScanPageResponse | null,
  curr: ScanPageResponse
): ScanPageResponse {
  const mergedResults: ScannedQuestionResult[] = curr.results.map((q) => {
    const col = q.excel_col;
    if (!historyMap[col]) {
      historyMap[col] = {
        totalScans: 0,
        confidentVotes: {},
        allVotes: {},
        bestResultByOption: {},
        latestResult: q,
      };
    }
    const h = historyMap[col];
    h.totalScans += 1;
    h.latestResult = q;

    const optKey =
      q.selected_option === null ? 'null' : String(q.selected_option);
    h.allVotes[optKey] = (h.allVotes[optKey] || 0) + 1;

    const prevBestForOpt = h.bestResultByOption[optKey];
    if (
      !prevBestForOpt ||
      (!q.needs_review && prevBestForOpt.needs_review) ||
      q.confidence >= prevBestForOpt.confidence
    ) {
      h.bestResultByOption[optKey] = q;
    }

    if (!q.needs_review && q.selected_option !== null) {
      h.confidentVotes[optKey] = (h.confidentVotes[optKey] || 0) + 1;
    }

    // Check confident votes first
    const confEntries = Object.entries(h.confidentVotes).sort(
      (a, b) => b[1] - a[1]
    );

    if (confEntries.length > 0) {
      const [topOptKey, topConfCount] = confEntries[0];
      const secondConfCount = confEntries[1]?.[1] || 0;
      const winningRes = h.bestResultByOption[topOptKey] || q;

      // If two different options have tied confident votes across scans, mark for review
      if (confEntries.length > 1 && topConfCount === secondConfCount) {
        return {
          ...winningRes,
          needs_review: true,
          review_reason: 'low_confidence',
          confidence: 0.68,
        };
      }

      // Clear confident winner across scans!
      return {
        ...winningRes,
        selected_option: Number(topOptKey),
        needs_review: false,
        review_reason: null,
        confidence: Math.min(0.99, winningRes.confidence + (topConfCount > 1 ? 0.03 : 0)),
      };
    }

    // No scan has read this question confidently yet -> pick most frequent tentative option and keep needs_review=true
    const allEntries = Object.entries(h.allVotes).sort((a, b) => b[1] - a[1]);
    const topAllKey = allEntries[0]?.[0] || optKey;
    const tentativeRes = h.bestResultByOption[topAllKey] || q;
    return {
      ...tentativeRes,
      needs_review: true,
    };
  });

  const totalQ = mergedResults.length;
  const needsReviewCodes = mergedResults
    .filter((r) => r.needs_review)
    .map((r) => r.question_code);
  const confidentCount = totalQ - needsReviewCodes.length;

  const useCurrPreview =
    !prevBestResponse ||
    curr.confident_count >= prevBestResponse.confident_count;

  return {
    ...curr,
    confident_count: confidentCount,
    needs_review_count: needsReviewCodes.length,
    needs_review_codes: needsReviewCodes,
    results: mergedResults,
    preview_image_base64: useCurrPreview
      ? curr.preview_image_base64
      : prevBestResponse.preview_image_base64,
    guidance_message: '',
  };
}

export const CameraScreen: React.FC<CameraScreenProps> = ({
  anketNo,
  pageNo,
  processing,
  torchEnabled,
  onToggleTorch,
  onLiveScanComplete,
  onCapturePhoto,
  onUseSamplePage,
  onCancel,
}) => {
  const insets = useSafeAreaInsets();
  const topSafePadding = Math.max(
    insets.top + 8,
    Platform.OS === 'android' ? (RNStatusBar.currentHeight || 36) + 12 : 20,
    46
  );
  const bottomSafePadding = Math.max(
    insets.bottom + 14,
    Platform.OS === 'android' ? 56 : 24
  );

  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [isScanningFrame, setIsScanningFrame] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(
    Dimensions.get('window').height
  );

  const [liveState, setLiveState] = useState<ScanPageResponse | null>(null);
  const [alignedFramesCount, setAlignedFramesCount] = useState(0);

  const voteHistoryRef = useRef<Record<number, QuestionVoteHistory>>({});
  const consensusRef = useRef<ScanPageResponse | null>(null);
  const alignedCountRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const lockedRef = useRef<boolean>(false);

  const laserAnim = useRef(new Animated.Value(0)).current;

  const resetMultiScanState = () => {
    voteHistoryRef.current = {};
    consensusRef.current = null;
    alignedCountRef.current = 0;
    setLiveState(null);
    setAlignedFramesCount(0);
  };

  useEffect(() => {
    mountedRef.current = true;
    lockedRef.current = false;
    resetMultiScanState();

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(laserAnim, {
          toValue: 1,
          duration: 2100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(laserAnim, {
          toValue: 0,
          duration: 2100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();

    return () => {
      mountedRef.current = false;
      loop.stop();
    };
  }, [pageNo, laserAnim]);

  // High-quality full-camera continuous scanning loop (without skipProcessing degradation)
  useEffect(() => {
    if (!permission?.granted || !cameraReady || processing) {
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const runNextLiveFrame = async () => {
      if (
        cancelled ||
        !mountedRef.current ||
        lockedRef.current ||
        !cameraRef.current
      ) {
        return;
      }

      try {
        setIsScanningFrame(true);
        const snap = await cameraRef.current.takePictureAsync({
          quality: 0.85,
          base64: true,
          shutterSound: false,
        });

        if (cancelled || !mountedRef.current || lockedRef.current) return;

        if (snap?.uri) {
          const frameRes = await scanPagePhoto(pageNo, snap.uri, snap.base64);
          if (cancelled || !mountedRef.current || lockedRef.current) return;

          if (frameRes.is_aligned) {
            alignedCountRef.current += 1;
            const consensus = accumulateMultiScanConsensus(
              voteHistoryRef.current,
              consensusRef.current,
              frameRes
            );
            consensusRef.current = consensus;
            setLiveState(consensus);
            setAlignedFramesCount(alignedCountRef.current);
          }
        }
      } catch {
        // Silent continuous scanning
      } finally {
        if (mountedRef.current && !cancelled) {
          setIsScanningFrame(false);
        }
      }

      if (!cancelled && mountedRef.current && !lockedRef.current) {
        timerId = setTimeout(runNextLiveFrame, 300);
      }
    };

    timerId = setTimeout(runNextLiveFrame, 300);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [permission?.granted, cameraReady, processing, pageNo]);

  const handleUserFinishScan = async () => {
    if (consensusRef.current) {
      lockedRef.current = true;
      onLiveScanComplete(consensusRef.current);
      return;
    }

    if (!cameraRef.current || isScanningFrame || processing) return;
    try {
      setIsScanningFrame(true);
      const snap = await cameraRef.current.takePictureAsync({
        quality: 0.88,
        base64: true,
        shutterSound: false,
      });
      if (!snap?.uri) return;

      const frameRes = await scanPagePhoto(pageNo, snap.uri, snap.base64);
      alignedCountRef.current += 1;
      const consensus = accumulateMultiScanConsensus(
        voteHistoryRef.current,
        consensusRef.current,
        frameRes
      );
      consensusRef.current = consensus;
      setLiveState(consensus);
      lockedRef.current = true;
      onLiveScanComplete(consensus);
    } catch {
      // ignore
    } finally {
      setIsScanningFrame(false);
    }
  };

  const handlePickFromGallery = async () => {
    if (processing) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      base64: true,
    });
    if (!res.canceled && res.assets && res.assets.length > 0) {
      const asset = res.assets[0];
      lockedRef.current = true;
      onCapturePhoto(asset.uri, asset.base64 || undefined);
    }
  };

  const totalQ = pageNo === 1 ? 41 : 44;
  const confidentQ = liveState ? liveState.confident_count : 0;
  const reviewQ = liveState ? liveState.needs_review_count : totalQ;
  const remainingScans = Math.max(0, TARGET_SCAN_ROUNDS - alignedFramesCount);
  const isTargetReached = alignedFramesCount >= TARGET_SCAN_ROUNDS;

  const scanRoundsPct = Math.min(
    100,
    Math.round((alignedFramesCount / TARGET_SCAN_ROUNDS) * 100)
  );
  const questionAccuracyPct = Math.min(
    100,
    Math.round((confidentQ / Math.max(1, totalQ)) * 100)
  );

  const laserTranslateY = laserAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [
      topSafePadding + 55,
      Math.max(350, viewportHeight - bottomSafePadding - 85),
    ],
  });

  return (
    <View
      style={styles.container}
      onLayout={(e) => setViewportHeight(e.nativeEvent.layout.height)}
    >
      {!permission ? (
        <View style={styles.permissionBox}>
          <ActivityIndicator color="#FFFFFF" />
        </View>
      ) : !permission.granted ? (
        <View style={styles.permissionBox}>
          <Text style={styles.permTitle}>Kamera İzni Gerekiyor</Text>
          <Text style={styles.permDesc}>
            Anket sayfasını taramak için kameraya izin verin.
          </Text>
          <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
            <Text style={styles.permBtnText}>Kameraya İzin Ver</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {/* Full-Screen Camera Background */}
          <CameraView
            ref={cameraRef}
            style={styles.cameraFullScreen}
            facing="back"
            enableTorch={torchEnabled}
            flash="off"
            animateShutter={false}
            onCameraReady={() => setCameraReady(true)}
          />

          {/* Subtle Full-Screen Scan Line */}
          <View style={styles.fullScreenLaserContainer} pointerEvents="none">
            <Animated.View
              style={[
                styles.fullScreenLaser,
                {
                  backgroundColor: isTargetReached ? '#10B981' : '#38BDF8',
                  transform: [{ translateY: laserTranslateY }],
                },
              ]}
            />
          </View>

          {/* Faded / Translucent Top & Bottom Overlay UI */}
          <View style={styles.overlayContainer} pointerEvents="box-none">
            <View pointerEvents="box-none">
              {/* Translucent Top Bar */}
              <View
                style={[
                  styles.translucentTopBar,
                  { paddingTop: topSafePadding },
                ]}
              >
                <TouchableOpacity
                  style={styles.fadedPillBtn}
                  onPress={onCancel}
                  disabled={processing}
                >
                  <Text style={styles.fadedPillText}>← İptal</Text>
                </TouchableOpacity>

                <View style={styles.fadedCenterPill}>
                  <Text style={styles.fadedTitleText}>
                    Anket #{anketNo} • Sayfa {pageNo}/2
                  </Text>
                  <Text style={styles.fadedProgressText}>
                    Tur: {alignedFramesCount}/{TARGET_SCAN_ROUNDS} (
                    {remainingScans > 0 ? `${remainingScans} kaldı` : 'Tamam ✓'})
                    {'  •  '}
                    Doğru: {confidentQ}/{totalQ}
                  </Text>

                  <View style={styles.miniBarsRow}>
                    <View style={styles.miniBarTrack}>
                      <View
                        style={[
                          styles.miniBarFill,
                          {
                            width: `${scanRoundsPct}%`,
                            backgroundColor: isTargetReached
                              ? '#10B981'
                              : '#38BDF8',
                          },
                        ]}
                      />
                    </View>
                    <View style={styles.miniBarTrack}>
                      <View
                        style={[
                          styles.miniBarFill,
                          {
                            width: `${questionAccuracyPct}%`,
                            backgroundColor: '#10B981',
                          },
                        ]}
                      />
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.fadedPillBtn}
                  onPress={resetMultiScanState}
                  disabled={processing}
                >
                  <Text style={styles.fadedPillText}>Sıfırla ↺</Text>
                </TouchableOpacity>
              </View>

              {/* Floating Flash / Torch Toggle Button */}
              {Platform.OS !== 'web' && (
                <View style={styles.torchRow} pointerEvents="box-none">
                  <TouchableOpacity
                    style={[
                      styles.torchPillBtn,
                      torchEnabled && styles.torchPillBtnActive,
                    ]}
                    onPress={onToggleTorch}
                    disabled={processing}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.torchPillText,
                        torchEnabled && styles.torchPillTextActive,
                      ]}
                    >
                      {torchEnabled ? '⚡ Flaş Açık' : '⚡ Flaş Kapalı'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* Translucent Bottom Bar */}
            <View
              style={[
                styles.translucentBottomBar,
                { paddingBottom: bottomSafePadding },
              ]}
            >
              <TouchableOpacity
                style={styles.fadedBottomSecondary}
                onPress={handlePickFromGallery}
                disabled={processing}
              >
                <Text style={styles.fadedBottomSecondaryText}>Galeri</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.fadedBottomPrimary,
                  isTargetReached && styles.fadedBottomPrimaryReady,
                ]}
                onPress={handleUserFinishScan}
                disabled={processing}
              >
                <Text style={styles.fadedBottomPrimaryTitle}>
                  ✓ Tarama Tamamlandı ({confidentQ}/{totalQ})
                </Text>
                <Text style={styles.fadedBottomPrimarySub}>
                  {remainingScans > 0
                    ? `${remainingScans} tur kaldı • Geçmek için dokunun`
                    : `${reviewQ} şüpheli/boş • Düzeltmeye geç`}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.fadedBottomSecondary}
                onPress={onUseSamplePage}
                disabled={processing}
              >
                <Text style={styles.fadedBottomSecondaryText}>
                  Örnek S.{pageNo}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </>
      )}

      {processing && (
        <View style={styles.processingModal}>
          <ActivityIndicator size="large" color="#38BDF8" />
          <Text style={styles.processingTitle}>
            Sayfa {pageNo} Okunuyor...
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  cameraFullScreen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  fullScreenLaserContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  fullScreenLaser: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 2,
    borderRadius: 1,
    opacity: 0.45,
  },
  overlayContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'space-between',
  },
  translucentTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.28)',
    gap: 8,
  },
  fadedPillBtn: {
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  fadedPillText: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 12,
    fontWeight: '700',
  },
  torchRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  torchPillBtn: {
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  torchPillBtnActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.88)',
    borderColor: '#FDE68A',
  },
  torchPillText: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 12,
    fontWeight: '800',
  },
  torchPillTextActive: {
    color: '#0F172A',
  },
  fadedCenterPill: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
  },
  fadedTitleText: {
    color: 'rgba(255, 255, 255, 0.95)',
    fontSize: 13,
    fontWeight: '800',
  },
  fadedProgressText: {
    color: 'rgba(226, 232, 240, 0.88)',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  miniBarsRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 6,
    marginTop: 5,
  },
  miniBarTrack: {
    flex: 1,
    height: 3.5,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 2,
    overflow: 'hidden',
  },
  miniBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  translucentBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    paddingHorizontal: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.28)',
    gap: 8,
  },
  fadedBottomSecondary: {
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    paddingHorizontal: 12,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fadedBottomSecondaryText: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 12,
    fontWeight: '700',
  },
  fadedBottomPrimary: {
    flex: 1,
    backgroundColor: 'rgba(37, 99, 235, 0.62)',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fadedBottomPrimaryReady: {
    backgroundColor: 'rgba(22, 163, 74, 0.68)',
  },
  fadedBottomPrimaryTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  fadedBottomPrimarySub: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 10.5,
    fontWeight: '600',
    marginTop: 1,
    textAlign: 'center',
  },
  permissionBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
    backgroundColor: '#0F172A',
  },
  permTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  permDesc: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 19,
  },
  permBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  permBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  processingModal: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  processingTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 12,
  },
});
