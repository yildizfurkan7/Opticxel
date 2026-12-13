import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { HomeScreen } from './src/components/HomeScreen';
import { CameraScreen } from './src/components/CameraScreen';
import { ReviewScreen } from './src/components/ReviewScreen';
import { SurveyDetailScreen } from './src/components/SurveyDetailScreen';
import {
  checkBackendHealth,
  exportAndShareExcel,
  fetchFilledSurveys,
  fetchNextSurveyId,
  fetchSurveyGroups,
  getApiBaseUrl,
  saveSurveyAnswers,
  scanPagePhoto,
  scanSamplePage,
  setApiBaseUrl,
} from './src/services/api';
import { getThemeColors } from './src/theme/theme';
import {
  DEFAULT_SURVEY_GROUPS,
  GroupSummaryItem,
  ScanPageResponse,
  SurveySummaryItem,
} from './src/types/api';

type ScreenStep =
  | 'HOME'
  | 'CAMERA_P1'
  | 'REVIEW_P1'
  | 'CAMERA_P2'
  | 'REVIEW_P2'
  | 'DETAIL';

export default function App() {
  const [step, setStep] = useState<ScreenStep>('HOME');
  const [isDark, setIsDark] = useState<boolean>(false);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [torchEnabled, setTorchEnabled] = useState<boolean>(false);
  const theme = getThemeColors(isDark);

  const [apiUrl, setApiUrlState] = useState<string>(getApiBaseUrl());
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [processingScan, setProcessingScan] = useState<boolean>(false);
  const [savingSurvey, setSavingSurvey] = useState<boolean>(false);

  const [groups, setGroups] = useState<GroupSummaryItem[]>(
    DEFAULT_SURVEY_GROUPS
  );
  const [selectedGroup, setSelectedGroup] = useState<GroupSummaryItem>(
    DEFAULT_SURVEY_GROUPS[0]
  );
  const selectedGroupIdRef = useRef<string>(DEFAULT_SURVEY_GROUPS[0].group_id);
  const refreshSeqRef = useRef<number>(0);
  const [globalFilledCount, setGlobalFilledCount] = useState<number>(0);
  const [globalTotalCapacity, setGlobalTotalCapacity] = useState<number>(570);

  const [anketNo, setAnketNo] = useState<number>(1);
  const [detailAnketNo, setDetailAnketNo] = useState<number>(1);
  const [filledCount, setFilledCount] = useState<number>(0);
  const [totalCapacity, setTotalCapacity] = useState<number>(
    DEFAULT_SURVEY_GROUPS[0].capacity
  );
  const [surveys, setSurveys] = useState<SurveySummaryItem[]>([]);

  const [scanPage1Data, setScanPage1Data] = useState<ScanPageResponse | null>(
    null
  );
  const [scanPage2Data, setScanPage2Data] = useState<ScanPageResponse | null>(
    null
  );
  const [answersMap, setAnswersMap] = useState<Record<number, number | null>>(
    {}
  );

  const toggleTheme = () => setIsDark((d) => !d);

  const showMessage = (title: string, message: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}\n\n${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  // Handle Android Hardware/Gesture Back Button so user can never get stuck on any screen
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'HOME') {
        return false;
      }
      if (step === 'REVIEW_P2' && !isDemoMode) {
        setStep('CAMERA_P2');
        return true;
      }
      if (step === 'CAMERA_P2') {
        setStep('REVIEW_P1');
        return true;
      }
      setStep('HOME');
      setIsDemoMode(false);
      return true;
    });
    return () => sub.remove();
  }, [step, isDemoMode]);

  const refreshDashboard = useCallback(async (overrideGroupId?: string) => {
    const reqId = ++refreshSeqRef.current;
    const targetGroupId = overrideGroupId || selectedGroupIdRef.current;
    setLoading(true);
    try {
      const healthy = await checkBackendHealth();
      if (reqId !== refreshSeqRef.current || targetGroupId !== selectedGroupIdRef.current) {
        return;
      }
      setIsConnected(healthy);
      if (healthy) {
        const [groupsInfo, nextInfo, surveysInfo] = await Promise.all([
          fetchSurveyGroups(),
          fetchNextSurveyId(targetGroupId),
          fetchFilledSurveys(targetGroupId),
        ]);
        if (reqId !== refreshSeqRef.current || targetGroupId !== selectedGroupIdRef.current) {
          return;
        }
        if (groupsInfo.groups && groupsInfo.groups.length > 0) {
          setGroups(groupsInfo.groups);
          const matched = groupsInfo.groups.find(
            (g) => g.group_id === targetGroupId
          );
          if (matched) {
            setSelectedGroup(matched);
            setTotalCapacity(matched.capacity);
          }
          setGlobalFilledCount(groupsInfo.total_filled || 0);
          if (typeof groupsInfo.total_capacity === 'number') {
            setGlobalTotalCapacity(groupsInfo.total_capacity);
          }
        }
        if (nextInfo.next_anket_no) {
          setAnketNo(nextInfo.next_anket_no);
        } else {
          setAnketNo(1);
        }
        setFilledCount(nextInfo.filled_count);
        if (nextInfo.total_capacity) {
          setTotalCapacity(nextInfo.total_capacity);
        }
        if (typeof nextInfo.global_filled_count === 'number') {
          setGlobalFilledCount(nextInfo.global_filled_count);
        }
        if (typeof nextInfo.global_total_capacity === 'number') {
          setGlobalTotalCapacity(nextInfo.global_total_capacity);
        }
        setSurveys(surveysInfo.surveys);
      }
    } catch {
      if (reqId === refreshSeqRef.current) {
        setIsConnected(false);
      }
    } finally {
      if (reqId === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    refreshDashboard();
  }, [refreshDashboard]);

  const handleSelectGroup = (newGroup: GroupSummaryItem) => {
    selectedGroupIdRef.current = newGroup.group_id;
    setSelectedGroup(newGroup);
    setTotalCapacity(newGroup.capacity);
    setAnketNo(newGroup.next_anket_no || 1);
    setFilledCount(newGroup.filled_count);
    setSurveys([]);
    refreshDashboard(newGroup.group_id);
  };

  const handleUpdateApiUrl = (newUrl: string) => {
    if (!setApiBaseUrl(newUrl)) {
      showMessage(
        'Geçersiz adres',
        'Lütfen sunucu adresini http://192.168.1.50:8000 biçiminde girin.'
      );
      return;
    }
    setApiUrlState(getApiBaseUrl());
    refreshDashboard();
  };

  const applyScannedResultsToMap = (scanRes: ScanPageResponse) => {
    setAnswersMap((prev) => {
      const next = { ...prev };
      for (const item of scanRes.results) {
        next[item.excel_col] = item.selected_option;
      }
      return next;
    });
  };

  const handleStartNewScan = () => {
    setIsDemoMode(false);
    setAnswersMap({});
    setScanPage1Data(null);
    setScanPage2Data(null);
    setStep('CAMERA_P1');
  };

  const handleOpenSurveyDetail = (targetNo: number) => {
    setDetailAnketNo(targetNo);
    setStep('DETAIL');
  };

  const handleRescanFromDetail = (targetNo: number) => {
    setIsDemoMode(false);
    setAnketNo(targetNo);
    setAnswersMap({});
    setScanPage1Data(null);
    setScanPage2Data(null);
    setStep('CAMERA_P1');
  };

  const handleQuickDemoScan = async () => {
    setLoading(true);
    try {
      setIsDemoMode(true);
      setAnswersMap({});
      const res1 = await scanSamplePage(1);
      setScanPage1Data(res1);
      applyScannedResultsToMap(res1);
      setStep('REVIEW_P1');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showMessage('Örnek Tarama Hatası', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleLiveScanLocked = (pageNo: 1 | 2, fusedRes: ScanPageResponse) => {
    applyScannedResultsToMap(fusedRes);
    if (pageNo === 1) {
      setScanPage1Data(fusedRes);
      setStep('REVIEW_P1');
    } else {
      setScanPage2Data(fusedRes);
      setStep('REVIEW_P2');
    }
  };

  const handleCapturePage = async (
    pageNo: 1 | 2,
    photoUri: string,
    photoBase64?: string
  ) => {
    setProcessingScan(true);
    try {
      const scanRes = await scanPagePhoto(pageNo, photoUri, photoBase64);
      handleLiveScanLocked(pageNo, scanRes);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showMessage(`Sayfa ${pageNo} OMR Hatası`, msg);
    } finally {
      setProcessingScan(false);
    }
  };

  const handleUseSampleForPage = async (pageNo: 1 | 2) => {
    setProcessingScan(true);
    try {
      const scanRes = await scanSamplePage(pageNo);
      handleLiveScanLocked(pageNo, scanRes);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showMessage(`Örnek Sayfa ${pageNo} Hatası`, msg);
    } finally {
      setProcessingScan(false);
    }
  };

  const handleSelectOption = (excelCol: number, option: number | null) => {
    setAnswersMap((prev) => ({
      ...prev,
      [excelCol]: option,
    }));
  };

  const handleConfirmPage1 = async () => {
    // If user entered via "Örnek Görselle Test Et", load Sample Page 2 directly so they don't get stuck on camera!
    if (isDemoMode) {
      await handleUseSampleForPage(2);
      return;
    }
    setStep('CAMERA_P2');
  };

  const handleExitToHome = () => {
    setIsDemoMode(false);
    setStep('HOME');
  };

  const handleConfirmAndSaveAll = async () => {
    setSavingSurvey(true);
    try {
      const ordered85: (number | null)[] = [];
      for (let col = 2; col <= 86; col++) {
        const val = answersMap[col];
        ordered85.push(val === undefined ? null : val);
      }

      const saveRes = await saveSurveyAnswers({
        group_id: selectedGroup.group_id,
        anket_no: anketNo,
        answers: ordered85,
      });

      showMessage('Kayıt Başarılı ✓', saveRes.message);
      setIsDemoMode(false);
      setStep('HOME');
      await refreshDashboard(selectedGroup.group_id);
      if (saveRes.next_anket_no) {
        setAnketNo(saveRes.next_anket_no);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showMessage('Excel Kaydetme Hatası', msg);
    } finally {
      setSavingSurvey(false);
    }
  };

  const handleExportExcel = async (groupId?: string, filename?: string) => {
    try {
      await exportAndShareExcel(
        groupId || selectedGroup.group_id,
        filename || selectedGroup.filename
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showMessage('Excel Dışa Aktarım Hatası', msg);
    }
  };

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {step === 'HOME' && (
        <HomeScreen
          groups={groups}
          selectedGroup={selectedGroup}
          onSelectGroup={handleSelectGroup}
          globalFilledCount={globalFilledCount}
          globalTotalCapacity={globalTotalCapacity}
          anketNo={anketNo}
          onChangeAnketNo={setAnketNo}
          filledCount={filledCount}
          totalCapacity={totalCapacity}
          surveys={surveys}
          apiUrl={apiUrl}
          isConnected={isConnected}
          loading={loading}
          theme={theme}
          onToggleTheme={toggleTheme}
          onUpdateApiUrl={handleUpdateApiUrl}
          onRefresh={() => refreshDashboard(selectedGroup.group_id)}
          onStartScan={handleStartNewScan}
          onQuickDemoScan={handleQuickDemoScan}
          onExportExcel={handleExportExcel}
          onOpenSurveyDetail={handleOpenSurveyDetail}
        />
      )}

      {step === 'DETAIL' && (
        <SurveyDetailScreen
          groupId={selectedGroup.group_id}
          groupName={selectedGroup.name}
          anketNo={detailAnketNo}
          theme={theme}
          onToggleTheme={toggleTheme}
          onBack={handleExitToHome}
          onRescanSurvey={handleRescanFromDetail}
          onSavedOrDeleted={() => refreshDashboard(selectedGroup.group_id)}
        />
      )}

      {step === 'CAMERA_P1' && (
        <CameraScreen
          anketNo={anketNo}
          pageNo={1}
          processing={processingScan}
          torchEnabled={torchEnabled}
          onToggleTorch={() => setTorchEnabled((prev) => !prev)}
          onLiveScanComplete={(fused) => handleLiveScanLocked(1, fused)}
          onCapturePhoto={(uri, b64) => handleCapturePage(1, uri, b64)}
          onUseSamplePage={() => handleUseSampleForPage(1)}
          onCancel={handleExitToHome}
        />
      )}

      {step === 'REVIEW_P1' && scanPage1Data && (
        <ReviewScreen
          anketNo={anketNo}
          groupName={selectedGroup.name}
          zarfCount={selectedGroup.zarf_count}
          scanData={scanPage1Data}
          answersMap={answersMap}
          saving={processingScan}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSelectOption={handleSelectOption}
          onRetakePhoto={() => {
            setIsDemoMode(false);
            setStep('CAMERA_P1');
          }}
          onExitHome={handleExitToHome}
          onConfirmPage={handleConfirmPage1}
        />
      )}

      {step === 'CAMERA_P2' && (
        <CameraScreen
          anketNo={anketNo}
          pageNo={2}
          processing={processingScan}
          torchEnabled={torchEnabled}
          onToggleTorch={() => setTorchEnabled((prev) => !prev)}
          onLiveScanComplete={(fused) => handleLiveScanLocked(2, fused)}
          onCapturePhoto={(uri, b64) => handleCapturePage(2, uri, b64)}
          onUseSamplePage={() => handleUseSampleForPage(2)}
          onCancel={handleExitToHome}
        />
      )}

      {step === 'REVIEW_P2' && scanPage2Data && (
        <ReviewScreen
          anketNo={anketNo}
          groupName={selectedGroup.name}
          zarfCount={selectedGroup.zarf_count}
          scanData={scanPage2Data}
          answersMap={answersMap}
          saving={savingSurvey}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSelectOption={handleSelectOption}
          onRetakePhoto={() => {
            setIsDemoMode(false);
            setStep('CAMERA_P2');
          }}
          onExitHome={handleExitToHome}
          onConfirmPage={handleConfirmAndSaveAll}
        />
      )}
    </SafeAreaProvider>
  );
}
