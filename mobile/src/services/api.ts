import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  DEFAULT_SURVEY_GROUPS,
  GroupsListResponse,
  NextIdResponse,
  QuestionMetaItem,
  SaveSurveyRequest,
  SaveSurveyResponse,
  ScanPageResponse,
  SurveyDetailResponse,
  SurveysListResponse,
} from '../types/api';

const CLIENT_SESSION_ID = `client_${Date.now()}_${Math.random()
  .toString(36)
  .slice(2, 8)}`;

export function getClientSessionId(): string {
  return CLIENT_SESSION_ID;
}

function detectDefaultApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location) {
      const { hostname, origin, port } = window.location;
      if (
        hostname.includes('exp.direct') ||
        hostname.includes('expo.dev') ||
        hostname.includes('ngrok') ||
        hostname.includes('tunnel') ||
        port === '8081'
      ) {
        return origin.replace(/\/+$/, '');
      }
      if (hostname) {
        return `http://${hostname}:8000`;
      }
    }
    return 'http://localhost:8000';
  }
  const hostUri =
    Constants.expoConfig?.hostUri ||
    (
      Constants as unknown as {
        manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } };
      }
    ).manifest2?.extra?.expoGo?.debuggerHost;
  if (hostUri) {
    const cleanHost = hostUri
      .split('/')[0]
      .replace(/:80$/, '')
      .replace(/:443$/, '');
    if (
      cleanHost.includes('exp.direct') ||
      cleanHost.includes('expo.dev') ||
      cleanHost.includes('ngrok') ||
      cleanHost.includes('tunnel')
    ) {
      return `https://${cleanHost}`;
    }
    const hostIp = cleanHost.split(':')[0];
    if (hostIp && /^\d+\.\d+\.\d+\.\d+$/.test(hostIp)) {
      return `http://${hostIp}:8000`;
    }
  }
  return 'http://localhost:8000';
}

let currentBaseUrl = detectDefaultApiBaseUrl();

export function getApiBaseUrl(): string {
  return currentBaseUrl;
}

/** Normalises a user-entered server address. Returns null if it is not a valid http(s) URL. */
export function normalizeApiUrl(url: string): string | null {
  let value = url.trim().replace(/\/+$/, '');
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  try {
    const parsed = new URL(value);
    if (!parsed.hostname) return null;
    return value;
  } catch {
    return null;
  }
}

export function setApiBaseUrl(url: string): boolean {
  const normalized = normalizeApiUrl(url);
  if (!normalized) return false;
  currentBaseUrl = normalized;
  return true;
}

/** fetch with a timeout so the UI never hangs on an unreachable server. */
function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(input, { ...init, signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  );
}

export async function checkBackendHealth(): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`${currentBaseUrl}/health`, {}, 4000);
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchSurveyGroups(): Promise<GroupsListResponse> {
  try {
    const res = await fetch(
      `${currentBaseUrl}/api/groups?client_id=${encodeURIComponent(
        CLIENT_SESSION_ID
      )}`
    );
    if (res.ok) {
      return res.json();
    }
  } catch {
    // Offline: fall back to the bundled group list
  }
  return {
    total_groups: 18,
    total_envelopes: 21,
    total_capacity: 570,
    total_filled: 0,
    groups: DEFAULT_SURVEY_GROUPS,
  };
}

export async function fetchNextSurveyId(
  groupId: string = 'grup_a'
): Promise<NextIdResponse> {
  const res = await fetch(
    `${currentBaseUrl}/api/next-id?group_id=${encodeURIComponent(
      groupId
    )}&client_id=${encodeURIComponent(CLIENT_SESSION_ID)}`
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Sıradaki Anket No alınamadı: ${errText}`);
  }
  return res.json();
}

export async function fetchFilledSurveys(
  groupId: string = 'grup_a'
): Promise<SurveysListResponse> {
  const res = await fetch(
    `${currentBaseUrl}/api/surveys?only_filled=true&group_id=${encodeURIComponent(
      groupId
    )}&client_id=${encodeURIComponent(CLIENT_SESSION_ID)}`
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anket listesi alınamadı: ${errText}`);
  }
  return res.json();
}

export async function fetchSurveyDetail(
  anketNo: number,
  groupId: string = 'grup_a'
): Promise<SurveyDetailResponse> {
  const res = await fetch(
    `${currentBaseUrl}/api/surveys/${anketNo}?group_id=${encodeURIComponent(
      groupId
    )}`
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anket #${anketNo} detayı alınamadı: ${errText}`);
  }
  const data = await res.json();

  if (Array.isArray(data.items) && data.items.length === 85) {
    return data as SurveyDetailResponse;
  }

  const qRes = await fetch(`${currentBaseUrl}/api/questions`);
  const qData = qRes.ok ? await qRes.json() : { questions: [] };
  const answers: (number | null)[] = data.answers || [];
  const items: QuestionMetaItem[] = (qData.questions || []).map(
    (q: Omit<QuestionMetaItem, 'selected_option'>, idx: number) => ({
      ...q,
      selected_option: answers[idx] ?? null,
    })
  );

  return {
    group_id: groupId,
    anket_no: anketNo,
    target_row: data.target_row || anketNo + 2,
    answered_count: data.answered_count || 0,
    blank_count: 85 - (data.answered_count || 0),
    updated_at: data.updated_at || null,
    answers,
    items,
  };
}

export async function clearSurveyOnBackend(
  anketNo: number,
  groupId: string = 'grup_a'
): Promise<SaveSurveyResponse> {
  const delRes = await fetch(
    `${currentBaseUrl}/api/surveys/${anketNo}?group_id=${encodeURIComponent(
      groupId
    )}`,
    {
      method: 'DELETE',
    }
  );
  if (delRes.ok) {
    return delRes.json();
  }
  return saveSurveyAnswers({
    group_id: groupId,
    anket_no: anketNo,
    answers: Array(85).fill(null),
    allow_overwrite: true,
  });
}

export async function scanPagePhoto(
  pageNo: 1 | 2,
  photoUri: string,
  photoBase64?: string
): Promise<ScanPageResponse> {
  const effectiveBase64 =
    photoBase64 ||
    (photoUri.startsWith('data:') ? photoUri.split(',')[1] : undefined);

  if (effectiveBase64) {
    const b64Res = await fetch(`${currentBaseUrl}/api/scan-base64/${pageNo}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: effectiveBase64 }),
    });
    if (b64Res.ok) {
      return b64Res.json();
    }
    if (b64Res.status !== 404) {
      const errBody = await b64Res
        .json()
        .catch(() => ({ detail: b64Res.statusText }));
      throw new Error(errBody.detail || `Sayfa ${pageNo} tarama hatası`);
    }
  }

  if (Platform.OS !== 'web') {
    const uploadRes = await FileSystem.uploadAsync(
      `${currentBaseUrl}/api/scan/${pageNo}`,
      photoUri,
      {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: 'file',
        mimeType: 'image/jpeg',
      }
    );

    if (uploadRes.status < 200 || uploadRes.status >= 300) {
      let detail = `Sayfa ${pageNo} tarama hatası (HTTP ${uploadRes.status})`;
      try {
        const parsed = JSON.parse(uploadRes.body);
        if (parsed?.detail) detail = parsed.detail;
      } catch {
        // ignore parse error
      }
      throw new Error(detail);
    }

    return JSON.parse(uploadRes.body) as ScanPageResponse;
  }

  const formData = new FormData();
  const blobRes = await fetch(photoUri);
  const blob = await blobRes.blob();
  formData.append('file', blob, `page_${pageNo}.jpg`);

  const res = await fetch(`${currentBaseUrl}/api/scan/${pageNo}`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(errBody.detail || `Sayfa ${pageNo} tarama hatası`);
  }

  return res.json();
}

export async function scanSamplePage(pageNo: 1 | 2): Promise<ScanPageResponse> {
  const res = await fetch(`${currentBaseUrl}/api/scan-sample/${pageNo}`, {
    method: 'POST',
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(errBody.detail || `Örnek Sayfa ${pageNo} tarama hatası`);
  }
  return res.json();
}

export async function saveSurveyAnswers(
  payload: SaveSurveyRequest
): Promise<SaveSurveyResponse> {
  const enrichedPayload: SaveSurveyRequest = {
    ...payload,
    group_id: payload.group_id || 'grup_a',
    client_id: payload.client_id || CLIENT_SESSION_ID,
    allow_overwrite: payload.allow_overwrite ?? false,
  };
  const res = await fetch(`${currentBaseUrl}/api/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(enrichedPayload),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(errBody.detail || 'Anket kaydetme hatası');
  }
  return res.json();
}

export async function exportAndShareExcel(
  groupId: string = 'grup_a',
  customFilename?: string
): Promise<void> {
  const query = groupId ? `?group_id=${encodeURIComponent(groupId)}` : '';
  const exportUrl = `${currentBaseUrl}/api/export${query}`;

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.open(exportUrl, '_blank');
    }
    return;
  }

  const isZip = groupId === 'zip';
  const targetFilename =
    customFilename ||
    (isZip
      ? 'opticxel_all_groups.zip'
      : groupId === 'master'
      ? 'survey_master.xlsx'
      : `${groupId}_Anket_Excel.xlsx`);

  const fileUri = `${FileSystem.documentDirectory}${targetFilename}`;
  const downloadRes = await FileSystem.downloadAsync(exportUrl, fileUri);

  if (downloadRes.status !== 200) {
    throw new Error(`Dosya indirilemedi (HTTP ${downloadRes.status})`);
  }

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Bu cihazda dosya paylaşımı desteklenmiyor.');
  }

  await Sharing.shareAsync(downloadRes.uri, {
    mimeType: isZip
      ? 'application/zip'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    dialogTitle: 'Opticxel - Excel dosyasını paylaş',
    UTI: isZip
      ? 'public.zip-archive'
      : 'org.openxmlformats.spreadsheetml.sheet',
  });
}
