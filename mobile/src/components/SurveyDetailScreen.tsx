import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  clearSurveyOnBackend,
  fetchSurveyDetail,
  saveSurveyAnswers,
} from '../services/api';
import { ThemeColors } from '../theme/theme';
import { QuestionMetaItem, SurveyDetailResponse } from '../types/api';

interface SurveyDetailScreenProps {
  groupId: string;
  groupName: string;
  anketNo: number;
  theme: ThemeColors;
  onToggleTheme: () => void;
  onBack: () => void;
  onRescanSurvey: (anketNo: number) => void;
  onSavedOrDeleted: () => void;
}

export const SurveyDetailScreen: React.FC<SurveyDetailScreenProps> = ({
  groupId,
  groupName,
  anketNo,
  theme,
  onToggleTheme,
  onBack,
  onRescanSurvey,
  onSavedOrDeleted,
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

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<SurveyDetailResponse | null>(null);
  const [editedMap, setEditedMap] = useState<Record<number, number | null>>({});
  const [hasChanges, setHasChanges] = useState(false);
  const [tab, setTab] = useState<'all' | 'p1' | 'p2' | 'blank'>('all');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetchSurveyDetail(anketNo, groupId);
        if (!active) return;
        setDetail(res);
        const map: Record<number, number | null> = {};
        for (const item of res.items) {
          map[item.excel_col] = item.selected_option;
        }
        setEditedMap(map);
        setHasChanges(false);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (Platform.OS === 'web') {
          window.alert(msg);
        } else {
          Alert.alert('Hata', msg);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [anketNo, groupId]);

  const handleSelectOption = (excelCol: number, opt: number | null) => {
    setEditedMap((prev) => ({
      ...prev,
      [excelCol]: opt,
    }));
    setHasChanges(true);
  };

  const answeredCount = useMemo(() => {
    return Object.values(editedMap).filter((v) => v !== null && v !== undefined)
      .length;
  }, [editedMap]);

  const blankCount = 85 - answeredCount;

  const filteredItems: QuestionMetaItem[] = useMemo(() => {
    if (!detail) return [];
    return detail.items.filter((item) => {
      if (tab === 'p1') return item.page_no === 1;
      if (tab === 'p2') return item.page_no === 2;
      if (tab === 'blank') return editedMap[item.excel_col] === null;
      return true;
    });
  }, [detail, tab, editedMap]);

  const handleSaveUpdates = async () => {
    setSaving(true);
    try {
      const ordered85: (number | null)[] = [];
      for (let col = 2; col <= 86; col++) {
        const v = editedMap[col];
        ordered85.push(v === undefined ? null : v);
      }
      const res = await saveSurveyAnswers({
        group_id: groupId,
        anket_no: anketNo,
        answers: ordered85,
        allow_overwrite: true,
      });
      setHasChanges(false);
      onSavedOrDeleted();
      if (Platform.OS === 'web') {
        window.alert(res.message);
      } else {
        Alert.alert('Güncellendi ✓', res.message);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (Platform.OS === 'web') {
        window.alert(msg);
      } else {
        Alert.alert('Kaydetme Hatası', msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleClearSurvey = () => {
    const doClear = async () => {
      setSaving(true);
      try {
        await clearSurveyOnBackend(anketNo, groupId);
        onSavedOrDeleted();
        onBack();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (Platform.OS === 'web') {
          window.alert(msg);
        } else {
          Alert.alert('Silme Hatası', msg);
        }
      } finally {
        setSaving(false);
      }
    };

    if (Platform.OS === 'web') {
      if (
        window.confirm(
          `Anket #${anketNo} (Satır ${anketNo + 2}) üzerindeki tüm yanıtları temizlemek istediğinize emin misiniz?`
        )
      ) {
        doClear();
      }
    } else {
      Alert.alert(
        `Anket #${anketNo} Kaydını Temizle`,
        `Satır ${anketNo + 2}'deki 85 yanıtın tamamı sıfırlanacak. Emin misiniz?`,
        [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Evet, Temizle', style: 'destructive', onPress: doClear },
        ]
      );
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      {/* Top Bar */}
      <View
        style={[
          styles.header,
          { paddingTop: topSafePadding, backgroundColor: theme.headerBg },
        ]}
      >
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <Text style={styles.backBtnText}>← Geri</Text>
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {groupName} — Anket #{anketNo}
          </Text>
          <Text style={styles.headerSub}>
            Satır {anketNo + 2} • {answeredCount} / 85 Yanıtlandı • {blankCount} Boş
          </Text>
        </View>

        <TouchableOpacity style={styles.themeBtn} onPress={onToggleTheme}>
          <Text style={styles.themeBtnText}>
            {theme.isDark ? '☀️ Açık' : '🌙 Koyu'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Top Summary & Action Bar */}
      <View
        style={[
          styles.summaryCard,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}
      >
        <View style={styles.summaryTopRow}>
          <View>
            <Text style={[styles.summaryTitle, { color: theme.text }]}>
              Anket #{anketNo} Yanıt Özeti ve Düzenleme
            </Text>
            <Text style={[styles.summarySub, { color: theme.textMuted }]}>
              {detail?.updated_at
                ? `Son Güncelleme: ${new Date(detail.updated_at).toLocaleString('tr-TR')}`
                : 'Aşağıdaki şıklara (1–6) dokunarak yanıtları değiştirebilirsiniz.'}
            </Text>
          </View>
        </View>

        <View style={styles.quickActionRow}>
          <TouchableOpacity
            style={[styles.rescanBtn, { backgroundColor: theme.primary }]}
            onPress={() => onRescanSurvey(anketNo)}
            disabled={saving}
          >
            <Text style={styles.rescanBtnText}>
              📷 Bu Anketi Kamera ile Yeniden Tara
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.clearBtn,
              {
                backgroundColor: theme.dangerSoft,
                borderColor: theme.danger,
              },
            ]}
            onPress={handleClearSurvey}
            disabled={saving}
          >
            <Text style={[styles.clearBtnText, { color: theme.danger }]}>
              Sil / Temizle
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Filter Tabs */}
      <View
        style={[
          styles.tabsBar,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}
      >
        {(
          [
            { key: 'all', label: 'Tümü (85)' },
            { key: 'p1', label: 'Sayfa 1 (41)' },
            { key: 'p2', label: 'Sayfa 2 (44)' },
            { key: 'blank', label: `Boş (${blankCount})` },
          ] as const
        ).map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              style={[
                styles.tabPill,
                active && { backgroundColor: theme.primary },
              ]}
              onPress={() => setTab(t.key)}
            >
              <Text
                style={[
                  styles.tabPillText,
                  { color: active ? '#FFFFFF' : theme.textMuted },
                ]}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.loaderText, { color: theme.textMuted }]}>
            Anket #{anketNo} verileri okunuyor...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={(item) => String(item.excel_col)}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View
              style={[
                styles.emptyBox,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                Bu filtrede gösterilecek soru bulunmuyor.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const currentVal = editedMap[item.excel_col];
            const opts = Array.from(
              { length: item.num_options },
              (_, i) => i + 1
            );

            return (
              <View
                style={[
                  styles.questionCard,
                  { backgroundColor: theme.card, borderColor: theme.border },
                ]}
              >
                <View style={styles.qHeader}>
                  <View style={styles.qBadgeRow}>
                    <Text style={[styles.qCode, { color: theme.text }]}>
                      Soru {item.question_code}
                    </Text>
                    <View
                      style={[
                        styles.colPill,
                        { backgroundColor: theme.cardElevated },
                      ]}
                    >
                      <Text
                        style={[
                          styles.colPillText,
                          { color: theme.textMuted },
                        ]}
                      >
                        Sayfa {item.page_no} • Sütun {item.excel_col_letter}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.valBadge,
                      {
                        backgroundColor:
                          currentVal !== null
                            ? theme.successSoft
                            : theme.dangerSoft,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.valBadgeText,
                        {
                          color:
                            currentVal !== null
                              ? theme.success
                              : theme.danger,
                        },
                      ]}
                    >
                      {currentVal !== null ? `Şık: ${currentVal}` : 'Boş'}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.qCat, { color: theme.textMuted }]}>
                  {item.category}
                </Text>
                <Text style={[styles.qText, { color: theme.textSecondary }]}>
                  {item.question_text}
                </Text>

                <View style={styles.optionsRow}>
                  {opts.map((optNum) => {
                    const selected = currentVal === optNum;
                    return (
                      <TouchableOpacity
                        key={optNum}
                        style={[
                          styles.optBtn,
                          {
                            backgroundColor: selected
                              ? theme.primary
                              : theme.cardElevated,
                            borderColor: selected
                              ? theme.primary
                              : theme.border,
                          },
                        ]}
                        onPress={() =>
                          handleSelectOption(item.excel_col, optNum)
                        }
                      >
                        <Text
                          style={[
                            styles.optBtnText,
                            {
                              color: selected ? '#FFFFFF' : theme.text,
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
                    onPress={() => handleSelectOption(item.excel_col, null)}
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
          }}
        />
      )}

      {/* Bottom Sticky Save Footer */}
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
            styles.saveBtn,
            {
              backgroundColor: hasChanges ? theme.success : theme.primary,
            },
          ]}
          onPress={handleSaveUpdates}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.saveBtnText}>
              {hasChanges
                ? `Değişiklikleri Excel'e Kaydet (Anket #${anketNo}) ✓`
                : `Anket #${anketNo} Yanıtlarını Yeniden Kaydet`}
            </Text>
          )}
        </TouchableOpacity>
      </View>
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
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  backBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  backBtnText: {
    color: '#93C5FD',
    fontSize: 13,
    fontWeight: '700',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
  },
  headerSub: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  themeBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  themeBtnText: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '700',
  },
  summaryCard: {
    marginHorizontal: 14,
    marginTop: 12,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  summarySub: {
    fontSize: 11,
    marginTop: 2,
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  rescanBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  rescanBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  clearBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  tabsBar: {
    flexDirection: 'row',
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 8,
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  tabPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  loaderBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderText: {
    marginTop: 10,
    fontSize: 13,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 24,
  },
  emptyBox: {
    padding: 24,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    marginTop: 12,
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '600',
  },
  questionCard: {
    borderRadius: 12,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
  },
  qHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  qCode: {
    fontSize: 14,
    fontWeight: '800',
  },
  colPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  colPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  valBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  valBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  qCat: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  qText: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
    marginBottom: 10,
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
  saveBtn: {
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
