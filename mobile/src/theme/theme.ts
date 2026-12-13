export interface ThemeColors {
  isDark: boolean;
  bg: string;
  card: string;
  cardElevated: string;
  headerBg: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  primary: string;
  primarySoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  inputBg: string;
}

export function getThemeColors(isDark: boolean): ThemeColors {
  if (isDark) {
    return {
      isDark: true,
      bg: '#0B1120',
      card: '#1E293B',
      cardElevated: '#334155',
      headerBg: '#090D16',
      text: '#F8FAFC',
      textSecondary: '#CBD5E1',
      textMuted: '#94A3B8',
      border: '#334155',
      primary: '#3B82F6',
      primarySoft: 'rgba(59, 130, 246, 0.2)',
      success: '#10B981',
      successSoft: 'rgba(16, 185, 129, 0.2)',
      warning: '#F59E0B',
      warningSoft: 'rgba(245, 158, 11, 0.2)',
      danger: '#EF4444',
      dangerSoft: 'rgba(239, 68, 68, 0.2)',
      inputBg: '#0F172A',
    };
  }

  return {
    isDark: false,
    bg: '#F1F5F9',
    card: '#FFFFFF',
    cardElevated: '#F8FAFC',
    headerBg: '#0F172A',
    text: '#0F172A',
    textSecondary: '#334155',
    textMuted: '#64748B',
    border: '#E2E8F0',
    primary: '#2563EB',
    primarySoft: '#EFF6FF',
    success: '#16A34A',
    successSoft: '#DCFCE7',
    warning: '#D97706',
    warningSoft: '#FEF3C7',
    danger: '#DC2626',
    dangerSoft: '#FEE2E2',
    inputBg: '#F8FAFC',
  };
}
