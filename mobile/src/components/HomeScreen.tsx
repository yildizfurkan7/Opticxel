import React, { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors } from '../theme/theme';
import { GroupSummaryItem, SurveySummaryItem } from '../types/api';

interface HomeScreenProps {
  groups: GroupSummaryItem[];
  selectedGroup: GroupSummaryItem;
  onSelectGroup: (group: GroupSummaryItem) => void;
  globalFilledCount: number;
  globalTotalCapacity: number;
  anketNo: number;
  onChangeAnketNo: (no: number) => void;
  filledCount: number;
  totalCapacity: number;
  surveys: SurveySummaryItem[];
  apiUrl: string;
  isConnected: boolean;
  loading: boolean;
  theme: ThemeColors;
  onToggleTheme: () => void;
  onUpdateApiUrl: (newUrl: string) => void;
  onRefresh: () => void;
  onStartScan: () => void;
  onQuickDemoScan: () => void;
  onExportExcel: (groupId?: string, filename?: string) => void;
  onOpenSurveyDetail: (anketNo: number) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  groups,
  selectedGroup,
  onSelectGroup,
  globalFilledCount,
  globalTotalCapacity,
  anketNo,
  onChangeAnketNo,
  filledCount,
  totalCapacity,
  surveys,
  apiUrl,
  isConnected,
  loading,
  theme,
  onToggleTheme,
  onUpdateApiUrl,
  onRefresh,
  onStartScan,
  onQuickDemoScan,
  onExportExcel,
  onOpenSurveyDetail,
}) => {
  const insets = useSafeAreaInsets();
  const topSafePadding = Math.max(
    insets.top + 8,
    Platform.OS === 'android' ? (RNStatusBar.currentHeight || 36) + 12 : 20,
    46
  );
  const bottomSafePadding = Math.max(
    insets.bottom + 14,
    Platform.OS === 'android' ? 54 : 24
  );

  const [urlDraft, setUrlDraft] = useState(apiUrl);
  const [showSettings, setShowSettings] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);

  const progressPct = Math.min(
    100,
    Math.round((filledCount / Math.max(1, totalCapacity)) * 100)
  );
  const isSingleEnvelope = selectedGroup.zarf_count <= 1;
  const currentZarfNo = isSingleEnvelope
    ? 1
    : Math.min(selectedGroup.zarf_count, Math.floor((anketNo - 1) / 25) + 1);
  const zarfInEnvelopeIndex = isSingleEnvelope
    ? anketNo
    : ((anketNo - 1) % 25) + 1;
  const currentZarfSize = isSingleEnvelope
    ? totalCapacity
    : Math.min(25, Math.max(1, totalCapacity - (currentZarfNo - 1) * 25));
  const totalEnvelopes = groups.reduce((acc, g) => acc + g.zarf_count, 0);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.bg, paddingBottom: bottomSafePadding },
      ]}
    >
      {/* Header */}
      <View
        style={[
          styles.header,
          { paddingTop: topSafePadding, backgroundColor: theme.headerBg },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Opticxel</Text>
          <Text style={styles.headerSub}>
            {groups.length} Grup • {totalEnvelopes} Zarf • Genel Toplam:{' '}
            {globalFilledCount}/{globalTotalCapacity}
          </Text>
        </View>

        <View style={styles.headerRightRow}>
          <TouchableOpacity style={styles.themeBtn} onPress={onToggleTheme}>
            <Text style={styles.themeBtnText}>
              {theme.isDark ? '☀️ Açık' : '🌙 Koyu'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.statusBadge,
              isConnected ? styles.statusOnline : styles.statusOffline,
            ]}
            onPress={() => setShowSettings((s) => !s)}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isConnected ? '#10B981' : '#EF4444' },
              ]}
            />
            <Text style={styles.statusText}>
              {isConnected ? 'Bağlı' : 'Bağlantı'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Server URL Drawer */}
      {showSettings && (
        <View style={styles.settingsCard}>
          <Text style={styles.settingsLabel}>
            Sunucu adresi (bilgisayarınızın yerel IP'si:8000):
          </Text>
          <View style={styles.urlRow}>
            <TextInput
              style={styles.urlInput}
              value={urlDraft}
              onChangeText={setUrlDraft}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="http://192.168.x.x:8000"
              placeholderTextColor="#64748B"
            />
            <TouchableOpacity
              style={styles.urlSaveBtn}
              onPress={() => {
                onUpdateApiUrl(urlDraft);
                setShowSettings(false);
              }}
            >
              <Text style={styles.urlSaveBtnText}>Kaydet</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Group selector card */}
      <View
        style={[
          styles.groupSelectorCard,
          { backgroundColor: theme.card, borderColor: theme.primary },
        ]}
      >
        <TouchableOpacity
          style={styles.groupTopRow}
          activeOpacity={0.85}
          onPress={() => setShowGroupModal(true)}
        >
          <View
            style={[
              styles.groupOrderBadge,
              { backgroundColor: theme.primary },
            ]}
          >
            <Text style={styles.groupOrderText}>{selectedGroup.order}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.groupLabelHint, { color: theme.primary }]}>
              AKTİF GRUP (DEĞİŞTİRMEK İÇİN DOKUNUN ▾)
            </Text>
            <Text
              style={[styles.groupNameTitle, { color: theme.text }]}
              numberOfLines={1}
            >
              {selectedGroup.name}
            </Text>
            <Text
              style={[styles.groupExcelSub, { color: theme.textMuted }]}
              numberOfLines={1}
            >
              📄 {selectedGroup.zarf_count} Zarf ({selectedGroup.capacity} Anket) •{' '}
              {selectedGroup.filename}
            </Text>
          </View>
        </TouchableOpacity>

        {/* For multi-envelope groups (e.g. 2-Zarf / 50 capacity), show quick Zarf jump tabs */}
        {selectedGroup.zarf_count >= 2 && (
          <View style={styles.zarfTabsRow}>
            {Array.from({ length: selectedGroup.zarf_count }, (_, idx) => {
              const zNo = idx + 1;
              const startNo = idx * 25 + 1;
              const endNo = Math.min(selectedGroup.capacity, zNo * 25);
              const isActiveZarf = currentZarfNo === zNo;
              return (
                <TouchableOpacity
                  key={zNo}
                  style={[
                    styles.zarfTabBtn,
                    {
                      backgroundColor: isActiveZarf
                        ? theme.primary
                        : theme.cardElevated,
                    },
                  ]}
                  onPress={() => onChangeAnketNo(startNo)}
                >
                  <Text
                    style={[
                      styles.zarfTabText,
                      { color: isActiveZarf ? '#FFFFFF' : theme.textSecondary },
                    ]}
                  >
                    📦 {zNo}. Zarf ({startNo}–{endNo})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* Main Stats Card */}
      <View
        style={[
          styles.statsCard,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}
      >
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={[styles.statLabel, { color: theme.textMuted }]}>
              GRUP ANKET NO (1–{totalCapacity})
            </Text>
            <View style={styles.anketStepper}>
              <TouchableOpacity
                style={[
                  styles.stepBtn,
                  { backgroundColor: theme.cardElevated },
                ]}
                onPress={() => onChangeAnketNo(Math.max(1, anketNo - 1))}
              >
                <Text style={[styles.stepBtnText, { color: theme.text }]}>
                  -
                </Text>
              </TouchableOpacity>
              <Text style={[styles.anketNoValue, { color: theme.primary }]}>
                #{anketNo}
              </Text>
              <TouchableOpacity
                style={[
                  styles.stepBtn,
                  { backgroundColor: theme.cardElevated },
                ]}
                onPress={() =>
                  onChangeAnketNo(Math.min(totalCapacity, anketNo + 1))
                }
              >
                <Text style={[styles.stepBtnText, { color: theme.text }]}>
                  +
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={[styles.rowHint, { color: theme.textMuted }]}>
              {currentZarfNo}. Zarf ({zarfInEnvelopeIndex}/{currentZarfSize}) • Satır:{' '}
              {anketNo + 2}
            </Text>
          </View>

          <View
            style={[styles.statDivider, { backgroundColor: theme.border }]}
          />

          <View style={styles.statBox}>
            <Text style={[styles.statLabel, { color: theme.textMuted }]}>
              BU GRUP DOLULUK
            </Text>
            <Text style={[styles.filledCountValue, { color: theme.text }]}>
              {filledCount}{' '}
              <Text style={[styles.capacityText, { color: theme.textMuted }]}>
                / {totalCapacity}
              </Text>
            </Text>
            <View
              style={[
                styles.progressTrack,
                { backgroundColor: theme.cardElevated },
              ]}
            >
              <View
                style={[styles.progressFill, { width: `${progressPct}%` }]}
              />
            </View>
            <Text style={[styles.rowHint, { color: theme.textMuted }]}>
              Genel Toplam: {globalFilledCount} / {globalTotalCapacity}
            </Text>
          </View>
        </View>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionsBox}>
        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
          onPress={onStartScan}
          disabled={loading}
        >
          <Text style={styles.primaryBtnTitle}>
            Yeni Anket Tara ({currentZarfNo}. Zarf • Anket #{anketNo})
          </Text>
          <Text style={styles.primaryBtnSub} numberOfLines={1}>
            {selectedGroup.name} → Excel'e Kaydet
          </Text>
        </TouchableOpacity>

        <View style={styles.secondaryRow}>
          <TouchableOpacity
            style={[
              styles.demoBtn,
              {
                backgroundColor: theme.primarySoft,
                borderColor: theme.primary,
              },
            ]}
            onPress={onQuickDemoScan}
            disabled={loading}
          >
            <Text style={[styles.demoBtnText, { color: theme.primary }]}>
              Örnek Görselle Test Et
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.exportBtn}
            onPress={() =>
              onExportExcel(selectedGroup.group_id, selectedGroup.filename)
            }
            disabled={loading}
          >
            <Text style={styles.exportBtnText}>Grup Excel'i İndir</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Saved Surveys List */}
      <View style={styles.listHeader}>
        <View style={{ flex: 1 }}>
          <Text
            style={[styles.listTitle, { color: theme.text }]}
            numberOfLines={1}
          >
            {selectedGroup.name} Kayıtları ({surveys.length}/{totalCapacity})
          </Text>
          <Text style={[styles.listSubHint, { color: theme.textMuted }]}>
            Detayları görmek veya düzenlemek için ankete dokunun
          </Text>
        </View>
        <TouchableOpacity onPress={onRefresh} disabled={loading}>
          <Text style={[styles.refreshLink, { color: theme.primary }]}>
            Yenile ↻
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.loaderText, { color: theme.textMuted }]}>
            Veriler yükleniyor...
          </Text>
        </View>
      ) : (
        <FlatList
          data={surveys}
          keyExtractor={(item) => `${selectedGroup.group_id}_${item.anket_no}`}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View
              style={[
                styles.emptyBox,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                Bu grupta henüz kayıt yok
              </Text>
              <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                "{selectedGroup.name}" için "Yeni Anket Tara" butonuna dokunarak
                ilk zarfı taramaya başlayabilirsiniz.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const zNo = isSingleEnvelope
              ? 1
              : item.zarf_no || Math.floor((item.anket_no - 1) / 25) + 1;
            return (
              <TouchableOpacity
                style={[
                  styles.surveyItem,
                  { backgroundColor: theme.card, borderColor: theme.border },
                ]}
                onPress={() => onOpenSurveyDetail(item.anket_no)}
                activeOpacity={0.75}
              >
                <View
                  style={[
                    styles.surveyBadge,
                    { backgroundColor: theme.primarySoft },
                  ]}
                >
                  <Text
                    style={[styles.surveyBadgeText, { color: theme.primary }]}
                  >
                    #{item.anket_no}
                  </Text>
                </View>
                <View style={styles.surveyInfo}>
                  <Text style={[styles.surveyRowTitle, { color: theme.text }]}>
                    Anket No #{item.anket_no} ({zNo}. Zarf • Satır{' '}
                    {item.target_row})
                  </Text>
                  <Text
                    style={[styles.surveyRowSub, { color: theme.textMuted }]}
                  >
                    {item.answered_count} / {item.total_questions} soru
                    yanıtlandı (%{Math.round(item.fill_ratio * 100)})
                  </Text>
                </View>
                <View
                  style={[
                    styles.detailPill,
                    { backgroundColor: theme.successSoft },
                  ]}
                >
                  <Text
                    style={[styles.detailPillText, { color: theme.success }]}
                  >
                    İncele →
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* Group selector & bulk Excel export modal */}
      <Modal
        visible={showGroupModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowGroupModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalContainer,
              {
                backgroundColor: theme.bg,
                paddingTop: topSafePadding,
                paddingBottom: bottomSafePadding,
              },
            ]}
          >
            <View
              style={[
                styles.modalHeader,
                { borderBottomColor: theme.border },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  Anket Grubu Seçin ({groups.length} Grup)
                </Text>
                <Text style={[styles.modalSub, { color: theme.textMuted }]}>
                  Toplam {totalEnvelopes} Zarf • {globalTotalCapacity} Anket • Taranan:{' '}
                  {globalFilledCount}/{globalTotalCapacity}
                </Text>
              </View>
              <TouchableOpacity
                style={[
                  styles.modalCloseBtn,
                  { backgroundColor: theme.cardElevated },
                ]}
                onPress={() => setShowGroupModal(false)}
              >
                <Text style={[styles.modalCloseText, { color: theme.text }]}>
                  Kapat ✕
                </Text>
              </TouchableOpacity>
            </View>

            {/* Bulk Export Buttons */}
            <View style={styles.bulkExportRow}>
              <TouchableOpacity
                style={[styles.bulkBtn, { backgroundColor: '#059669' }]}
                onPress={() =>
                  onExportExcel('zip', 'opticxel_all_groups.zip')
                }
              >
                <Text style={styles.bulkBtnText}>
                  📦 Tüm {groups.length} Excel'i İndir (.ZIP)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.bulkBtn, { backgroundColor: '#2563EB' }]}
                onPress={() =>
                  onExportExcel(
                    'master',
                    'survey_master.xlsx'
                  )
                }
              >
                <Text style={styles.bulkBtnText}>
                  📊 Ana Excel İndir ({globalTotalCapacity})
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.groupModalList}>
              {groups.map((g) => {
                const isSelected = g.group_id === selectedGroup.group_id;
                const gPct = Math.min(
                  100,
                  Math.round((g.filled_count / Math.max(1, g.capacity)) * 100)
                );
                return (
                  <View
                    key={g.group_id}
                    style={[
                      styles.groupItemCard,
                      {
                        backgroundColor: theme.card,
                        borderColor: isSelected ? theme.primary : theme.border,
                        borderWidth: isSelected ? 2 : 1,
                      },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.groupItemSelectArea}
                      onPress={() => {
                        onSelectGroup(g);
                        setShowGroupModal(false);
                      }}
                    >
                      <View
                        style={[
                          styles.groupOrderBadge,
                          {
                            backgroundColor: isSelected
                              ? theme.primary
                              : theme.cardElevated,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.groupOrderText,
                            {
                              color: isSelected ? '#FFFFFF' : theme.text,
                            },
                          ]}
                        >
                          {g.order}
                        </Text>
                      </View>

                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.groupItemTitle,
                            { color: theme.text },
                          ]}
                        >
                          {g.name}
                        </Text>
                        <Text
                          style={[
                            styles.groupItemSub,
                            { color: theme.textMuted },
                          ]}
                        >
                          📦 {g.zarf_count} Zarf ({g.capacity} Anket) • Dolu:{' '}
                          {g.filled_count}/{g.capacity} (%{gPct})
                        </Text>
                        <View
                          style={[
                            styles.groupMiniBarTrack,
                            { backgroundColor: theme.cardElevated },
                          ]}
                        >
                          <View
                            style={[
                              styles.groupMiniBarFill,
                              { width: `${gPct}%` },
                            ]}
                          />
                        </View>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.groupDownloadBtn,
                        { backgroundColor: theme.successSoft },
                      ]}
                      onPress={() => onExportExcel(g.group_id, g.filename)}
                    >
                      <Text
                        style={[
                          styles.groupDownloadText,
                          { color: theme.success },
                        ]}
                      >
                        📥 Excel
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          </View>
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
  },
  headerRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  themeBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
  },
  themeBtnText: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '700',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  statusOnline: {
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
  },
  statusOffline: {
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 5,
  },
  statusText: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '700',
  },
  settingsCard: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  settingsLabel: {
    color: '#CBD5E1',
    fontSize: 12,
    marginBottom: 6,
  },
  urlRow: {
    flexDirection: 'row',
    gap: 8,
  },
  urlInput: {
    flex: 1,
    backgroundColor: '#0F172A',
    color: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#334155',
  },
  urlSaveBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 8,
  },
  urlSaveBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  groupSelectorCard: {
    marginHorizontal: 14,
    marginTop: 12,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
  },
  groupTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  groupOrderBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupOrderText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  groupLabelHint: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  groupNameTitle: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 1,
  },
  groupExcelSub: {
    fontSize: 11,
    marginTop: 2,
  },
  zarfTabsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  zarfTabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  zarfTabText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  statsCard: {
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 10,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 64,
  },
  statLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  anketStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
    gap: 12,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    fontSize: 18,
    fontWeight: '800',
  },
  anketNoValue: {
    fontSize: 26,
    fontWeight: '800',
  },
  rowHint: {
    fontSize: 10.5,
    marginTop: 4,
  },
  filledCountValue: {
    fontSize: 24,
    fontWeight: '800',
    marginTop: 6,
  },
  capacityText: {
    fontSize: 14,
    fontWeight: '500',
  },
  progressTrack: {
    width: '80%',
    height: 6,
    borderRadius: 3,
    marginTop: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#10B981',
  },
  actionsBox: {
    paddingHorizontal: 14,
    gap: 8,
  },
  primaryBtn: {
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
  },
  primaryBtnTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  primaryBtnSub: {
    color: '#DBEAFE',
    fontSize: 11.5,
    marginTop: 2,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  demoBtn: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  demoBtnText: {
    fontWeight: '700',
    fontSize: 12.5,
  },
  exportBtn: {
    flex: 1,
    backgroundColor: '#059669',
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  exportBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12.5,
  },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 12,
    marginBottom: 6,
    gap: 8,
  },
  listTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  listSubHint: {
    fontSize: 11,
    marginTop: 1,
  },
  refreshLink: {
    fontSize: 13,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 24,
  },
  loaderBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderText: {
    marginTop: 8,
    fontSize: 13,
  },
  emptyBox: {
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    marginTop: 6,
    borderWidth: 1,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 5,
    lineHeight: 17,
  },
  surveyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 11,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
  },
  surveyBadge: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  surveyBadgeText: {
    fontWeight: '800',
    fontSize: 13.5,
  },
  surveyInfo: {
    flex: 1,
  },
  surveyRowTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  surveyRowSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  detailPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  detailPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
  },
  modalContainer: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  modalSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  modalCloseBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  modalCloseText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  bulkExportRow: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  bulkBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  bulkBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
  },
  groupModalList: {
    paddingHorizontal: 14,
    paddingBottom: 28,
    gap: 8,
  },
  groupItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    padding: 11,
    gap: 10,
  },
  groupItemSelectArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  groupItemTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  groupItemSub: {
    fontSize: 11,
    marginTop: 2,
  },
  groupMiniBarTrack: {
    width: '90%',
    height: 5,
    borderRadius: 3,
    marginTop: 5,
    overflow: 'hidden',
  },
  groupMiniBarFill: {
    height: '100%',
    backgroundColor: '#10B981',
  },
  groupDownloadBtn: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
  },
  groupDownloadText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
});
