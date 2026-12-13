import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors } from '../theme/theme';
import { ScannedQuestionResult, ScanPageResponse } from '../types/api';

interface ReviewScreenProps {
  anketNo: number;
  groupName?: string;
  zarfCount?: number;
  scanData: ScanPageResponse;
  answersMap: Record<number, number | null>;
  saving: boolean;
  theme: ThemeColors;
  onToggleTheme: () => void;
  onSelectOption: (excelCol: number, option: number | null) => void;
  onRetakePhoto: () => void;
  onExitHome: () => void;
  onConfirmPage: () => void;
}

export const ReviewScreen: React.FC<ReviewScreenProps> = ({
  anketNo,
  groupName,
  zarfCount,
  scanData,
  answersMap,
  saving,
  theme,
  onToggleTheme,
  onSelectOption,
  onRetakePhoto,
  onExitHome,
  onConfirmPage,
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

  const [filterMode, setFilterMode] = useState<'review' | 'all'>(
    scanData.needs_review_count > 0 ? 'review' : 'all'
  );
  const [zoomImageVisible, setZoomImageVisible] = useState(false);
  const [userVerifiedCols, setUserVerifiedCols] = useState<
    Record<number, boolean>
  >({});

  const reviewItems = useMemo(
    () => scanData.results.filter((r) => r.needs_review),
    [scanData.results]
  );

  const remainingUnverifiedReviewItems = useMemo(
    () => reviewItems.filter((r) => !userVerifiedCols[r.excel_col]),
    [reviewItems, userVerifiedCols]
  );

  const displayedQuestions: ScannedQuestionResult[] =
    filterMode === 'review' && reviewItems.length > 0
      ? reviewItems
      : scanData.results;

  const previewUri = `data:image/jpeg;base64,${scanData.preview_image_base64}`;
  const zarfNo =
    (zarfCount ?? 1) <= 1
      ? 1
      : Math.min(zarfCount ?? 1, Math.floor((anketNo - 1) / 25) + 1);

  const handleTapOption = (excelCol: number, optNum: number | null) => {
    onSelectOption(excelCol, optNum);
    setUserVerifiedCols((prev) => ({ ...prev, [excelCol]: true }));
  };

  const handleConfirmPressed = () => {
    if (remainingUnverifiedReviewItems.length > 0) {
      const codes = remainingUnverifiedReviewItems
        .map((r) => r.question_code)
        .join(', ');
      if (Platform.OS === 'web') {
        const ok = window.confirm(
          `Henüz dokunarak onaylamadığınız ${remainingUnverifiedReviewItems.length} şüpheli soru var (Soru: ${codes}).\n\nYine de mevcut şıklarla devam etmek istiyor musunuz?`
        );
        if (ok) onConfirmPage();
      } else {
        Alert.alert(
          `Kontrol Bekleyen ${remainingUnverifiedReviewItems.length} Soru Var`,
          `Soru ${codes} çift işaretli, silik veya boş görünüyor. Lütfen doğru şıkka dokunarak onaylayın veya olduğu gibi devam edin.`,
          [
            {
              text: 'Önce Soruları Kontrol Et',
              style: 'cancel',
              onPress: () => setFilterMode('review'),
            },
            {
              text: 'Olduğu Gibi Onayla',
              style: 'default',
              onPress: onConfirmPage,
            },
          ]
        );
      }
      return;
    }
    onConfirmPage();
  };

  const getReasonBadge = (q: ScannedQuestionResult) => {
    if (userVerifiedCols[q.excel_col]) {
      return {
        label: '✓ Kullanıcı Doğruladı',
        bg: theme.successSoft,
        fg: theme.success,
      };
    }
    if (!q.needs_review) {
      if (q.auto_corrected) {
        return {
          label: `✨ Çoklu-Kare Doğruladı (%${Math.round(q.confidence * 100)})`,
          bg: theme.primarySoft,
          fg: theme.primary,
        };
      }
      return {
        label: `Emin (%${Math.round(q.confidence * 100)})`,
        bg: theme.successSoft,
        fg: theme.success,
      };
    }
    if (q.review_reason === 'double_mark') {
      return {
        label: 'Çift İşaret / Belirsiz',
        bg: theme.warningSoft,
        fg: theme.warning,
      };
    }
    if (q.review_reason === 'blank') {
      return {
        label: 'Boş Bırakılmış',
        bg: theme.dangerSoft,
        fg: theme.danger,
      };
    }
    return {
      label: `Kontrol Gerekli (%${Math.round(q.confidence * 100)})`,
      bg: theme.warningSoft,
      fg: theme.warning,
    };
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      {/* Header with explicit "✕ Çıkış" (Home) and "↺ Tara" buttons */}
      <View
        style={[
          styles.header,
          { paddingTop: topSafePadding, backgroundColor: theme.headerBg },
        ]}
      >
        <View style={styles.leftActionsRow}>
          <TouchableOpacity
            style={styles.exitHomeBtn}
            onPress={onExitHome}
            disabled={saving}
          >
            <Text style={styles.exitHomeText}>✕ Çıkış</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.retakeBtn}
            onPress={onRetakePhoto}
            disabled={saving}
          >
            <Text style={styles.retakeText}>↺ Tara</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Anket #{anketNo} ({zarfNo}. Zarf) — S.{scanData.page_no}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {groupName ? `${groupName} • ` : ''}
            {remainingUnverifiedReviewItems.length > 0
              ? `${remainingUnverifiedReviewItems.length} Soru Kontrol Bekliyor`
              : 'Tümü Doğrulandı ✓'}
          </Text>
        </View>

        <TouchableOpacity style={styles.themeBtn} onPress={onToggleTheme}>
          <Text style={styles.themeBtnText}>
            {theme.isDark ? '☀️' : '🌙'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Annotated Preview Card */}
        <View
          style={[
            styles.previewCard,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}
        >
          <View style={styles.previewHeader}>
            <Text style={[styles.previewTitle, { color: theme.text }]}>
              İşaretli OMR Önizleme Görseli
            </Text>
            <TouchableOpacity onPress={() => setZoomImageVisible(true)}>
              <Text style={[styles.zoomBtnText, { color: theme.primary }]}>
                Tam Ekran Büyüt 🔍
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => setZoomImageVisible(true)}
          >
            <Image
              source={{ uri: previewUri }}
              style={styles.previewImage}
              resizeMode="contain"
            />
          </TouchableOpacity>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#16A34A' }]} />
              <Text style={[styles.legendText, { color: theme.textSecondary }]}>
                Yeşil: Emin Olunan
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#F59E0B' }]} />
              <Text style={[styles.legendText, { color: theme.textSecondary }]}>
                Sarı: Aday Şık
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#DC2626' }]} />
              <Text style={[styles.legendText, { color: theme.textSecondary }]}>
                Kırmızı: Çift/Boş
              </Text>
            </View>
          </View>
        </View>

        {/* Needs Review Alert Banner */}
        {remainingUnverifiedReviewItems.length > 0 ? (
          <View
            style={[
              styles.alertBanner,
              {
                backgroundColor: theme.warningSoft,
                borderColor: theme.warning,
              },
            ]}
          >
            <Text style={[styles.alertTitle, { color: theme.warning }]}>
              ⚠️ Kontrol Gerektiren Sorular ({remainingUnverifiedReviewItems.length}):{' '}
              {remainingUnverifiedReviewItems
                .map((r) => `Soru ${r.question_code}`)
                .join(', ')}
            </Text>
            <Text style={[styles.alertSub, { color: theme.textSecondary }]}>
              Aşağıdaki sorularda çift işaretleme, silik işaretleme veya boş
              bırakma tespit edildi. Doğru şıkka (1–6) dokunarak onaylayın.
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.successBanner,
              {
                backgroundColor: theme.successSoft,
                borderColor: theme.success,
              },
            ]}
          >
            <Text style={[styles.successTitle, { color: theme.success }]}>
              ✓ Tüm Sorular Doğrulandı ve Onaya Hazır
            </Text>
            <Text style={[styles.successSub, { color: theme.textSecondary }]}>
              İsterseniz tüm soruları gözden geçirebilir veya alttaki yeşil
              butonla onaylayabilirsiniz.
            </Text>
          </View>
        )}

        {/* Filter Tabs */}
        <View
          style={[
            styles.tabsRow,
            { backgroundColor: theme.cardElevated },
          ]}
        >
          <TouchableOpacity
            style={[
              styles.tabBtn,
              filterMode === 'review' && { backgroundColor: theme.card },
            ]}
            onPress={() => setFilterMode('review')}
          >
            <Text
              style={[
                styles.tabBtnText,
                {
                  color:
                    filterMode === 'review' ? theme.text : theme.textMuted,
                  fontWeight: filterMode === 'review' ? '800' : '600',
                },
              ]}
            >
              Kontrol Gerektirenler ({scanData.needs_review_count})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.tabBtn,
              filterMode === 'all' && { backgroundColor: theme.card },
            ]}
            onPress={() => setFilterMode('all')}
          >
            <Text
              style={[
                styles.tabBtnText,
                {
                  color: filterMode === 'all' ? theme.text : theme.textMuted,
                  fontWeight: filterMode === 'all' ? '800' : '600',
                },
              ]}
            >
              Tüm Sorular ({scanData.total_questions})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Questions List */}
        {displayedQuestions.map((q) => {
          const currentVal = answersMap[q.excel_col];
          const isVerified = Boolean(userVerifiedCols[q.excel_col]);
          const badge = getReasonBadge(q);
          const optionsArray = Array.from(
            { length: q.num_options },
            (_, i) => i + 1
          );

          return (
            <View
              key={q.excel_col}
              style={[
                styles.questionCard,
                {
                  backgroundColor: theme.card,
                  borderColor:
                    q.needs_review && !isVerified
                      ? theme.warning
                      : isVerified
                      ? theme.success
                      : theme.border,
                  borderWidth: q.needs_review ? 1.5 : 1,
                },
              ]}
            >
              <View style={styles.qHeaderRow}>
                <View style={styles.qCodeBox}>
                  <Text style={[styles.qCodeText, { color: theme.text }]}>
                    Soru {q.question_code}
                  </Text>
                  <View
                    style={[
                      styles.qColPill,
                      { backgroundColor: theme.cardElevated },
                    ]}
                  >
                    <Text
                      style={[styles.qColText, { color: theme.textMuted }]}
                    >
                      Sütun {q.excel_col_letter}
                    </Text>
                  </View>
                </View>

                <View
                  style={[styles.reasonBadge, { backgroundColor: badge.bg }]}
                >
                  <Text style={[styles.reasonBadgeText, { color: badge.fg }]}>
                    {badge.label}
                  </Text>
                </View>
              </View>

              <Text style={[styles.qCategory, { color: theme.textMuted }]}>
                {q.category}
              </Text>
              <Text style={[styles.qText, { color: theme.textSecondary }]}>
                {q.question_text}
              </Text>

              {/* Option Picker Row */}
              <View style={styles.optionsRow}>
                {optionsArray.map((optNum) => {
                  const isSelected = currentVal === optNum;
                  return (
                    <TouchableOpacity
                      key={optNum}
                      style={[
                        styles.optBtn,
                        {
                          backgroundColor: isSelected
                            ? theme.primary
                            : theme.cardElevated,
                          borderColor: isSelected
                            ? theme.primary
                            : theme.border,
                        },
                      ]}
                      onPress={() => handleTapOption(q.excel_col, optNum)}
                    >
                      <Text
                        style={[
                          styles.optBtnText,
                          {
                            color: isSelected ? '#FFFFFF' : theme.text,
                          },
                        ]}
                      >
                        {optNum}
                      </Text>
                    </TouchableOpacity>
                  );
                })}

                <TouchableOpacity
                  style={[
                    styles.blankBtn,
                    {
                      backgroundColor:
                        currentVal === null
                          ? theme.danger
                          : theme.cardElevated,
                      borderColor:
                        currentVal === null ? theme.danger : theme.border,
                    },
                  ]}
                  onPress={() => handleTapOption(q.excel_col, null)}
                >
                  <Text
                    style={[
                      styles.blankBtnText,
                      {
                        color:
                          currentVal === null ? '#FFFFFF' : theme.textMuted,
                      },
                    ]}
                  >
                    Boş
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>

      {/* Bottom Sticky Confirm Bar */}
      <View
        style={[
          styles.bottomFooter,
          {
            paddingBottom: bottomSafePadding,
            backgroundColor: theme.card,
            borderTopColor: theme.border,
          },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.confirmBtn,
            {
              backgroundColor:
                remainingUnverifiedReviewItems.length > 0
                  ? '#D97706'
                  : '#16A34A',
            },
          ]}
          onPress={handleConfirmPressed}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.confirmBtnText}>
              {scanData.page_no === 1
                ? remainingUnverifiedReviewItems.length > 0
                  ? `Sayfa 1'i Onayla (${remainingUnverifiedReviewItems.length} Soru Kontrol Bekliyor) →`
                  : "Sayfa 1'i Onayla ve Sayfa 2'ye Geç →"
                : remainingUnverifiedReviewItems.length > 0
                ? `Anket #${anketNo}'i Kaydet (${remainingUnverifiedReviewItems.length} Şüpheli Soru) ✓`
                : `Onayla ve Anket #${anketNo}'i Excel'e Kaydet ✓`}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Full Screen Zoom Modal */}
      <Modal
        visible={zoomImageVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setZoomImageVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              Sayfa {scanData.page_no} OMR Görseli (Anket #{anketNo})
            </Text>
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setZoomImageVisible(false)}
            >
              <Text style={styles.modalCloseText}>Kapat ✕</Text>
            </TouchableOpacity>
          </View>
          <Image
            source={{ uri: previewUri }}
            style={styles.modalFullImage}
            resizeMode="contain"
          />
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 6,
  },
  leftActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  exitHomeBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
    borderWidth: 1,
    borderColor: '#EF4444',
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
  },
  exitHomeText: {
    color: '#FCA5A5',
    fontSize: 11.5,
    fontWeight: '800',
  },
  retakeBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
  },
  retakeText: {
    color: '#93C5FD',
    fontSize: 11.5,
    fontWeight: '700',
  },
  headerCenter: {
    alignItems: 'center',
    flex: 1,
    paddingHorizontal: 4,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  headerSub: {
    color: '#94A3B8',
    fontSize: 10.5,
    marginTop: 2,
  },
  themeBtn: {
    backgroundColor: '#1E293B',
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  themeBtnText: {
    fontSize: 14,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 32,
  },
  previewCard: {
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
  },
  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  previewTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  zoomBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  previewImage: {
    width: '100%',
    height: 300,
    backgroundColor: '#0F172A',
    borderRadius: 10,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 5,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
  },
  alertBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  alertTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  alertSub: {
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  successBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  successTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  successSub: {
    fontSize: 12,
    marginTop: 4,
  },
  tabsRow: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabBtnText: {
    fontSize: 12,
  },
  questionCard: {
    borderRadius: 12,
    padding: 13,
    marginBottom: 10,
  },
  qHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qCodeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  qCodeText: {
    fontSize: 14,
    fontWeight: '800',
  },
  qColPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  qColText: {
    fontSize: 11,
    fontWeight: '600',
  },
  reasonBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  reasonBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  qCategory: {
    fontSize: 11,
    marginTop: 6,
    fontWeight: '600',
  },
  qText: {
    fontSize: 13,
    marginTop: 2,
    marginBottom: 10,
    fontWeight: '500',
    lineHeight: 18,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  optBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  blankBtn: {
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
  },
  blankBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  bottomFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  confirmBtn: {
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 42,
    paddingBottom: 12,
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modalCloseBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  modalCloseText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  modalFullImage: {
    flex: 1,
    width: '100%',
  },
});
