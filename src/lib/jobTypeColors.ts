export interface JobTypeCardTheme {
  cardClass: string;
  focusHeaderClass: string;
  waitingCardClass: string;
  waitingBadgeClass: string;
  headerBgClass: string;
  headerTextClass: string;
  headerMutedClass: string;
  rowBgClass: string;
  squareClass: string;
  accentTextClass: string;
  titleClass: string;
  metaClass: string;
  statusClass: string;
  messageBoxClass: string;
  messageLabelClass: string;
  dividerClass: string;
  infoTextClass: string;
  adminBadgeClass: string;
  primaryButtonClass: string;
  helperButtonClass: string;
  iconButtonClass: string;
  isDark: boolean;
}

const DARK_BASE_COMMON = {
  titleClass: 'text-white',
  metaClass: 'text-zinc-400',
  messageBoxClass: 'bg-black/35 text-zinc-200 border border-white/10',
  messageLabelClass: 'text-zinc-400',
  dividerClass: 'border-white/10',
  infoTextClass: 'text-zinc-300',
  adminBadgeClass: 'text-[#22D3EE]',
  helperButtonClass: 'border border-white/15 bg-white/5 text-white hover:bg-white/10',
  iconButtonClass: 'border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10 hover:text-white',
  isDark: true,
} as const;

export function getJobTypeCardTheme(jobType: string | null | undefined): JobTypeCardTheme {
  const norm = (jobType ?? '').trim().toLocaleUpperCase('tr-TR');

  // ELEKTRİK ARIZA -> Warm golden yellow
  if (norm.includes('ELEKTRİK') || norm.includes('ELEKTRIK')) {
    return {
      cardClass: 'bg-[#17170F] border-[#D4C94E]/75 text-white',
      focusHeaderClass:
        'border-[#E2D86A]/55 bg-gradient-to-r from-[#201E0C] via-[#18170D] to-[#11120B] shadow-[0_0_22px_rgba(226,216,106,0.16)] hover:border-[#E2D86A]/80',
      waitingCardClass:
        'border border-[#E2D86A]/45 bg-gradient-to-br from-[#23200C] via-[#19180D] to-[#12120B] shadow-[0_0_14px_rgba(226,216,106,0.09)] hover:border-[#E2D86A]/75',
      waitingBadgeClass:
        'border-[#E2D86A]/40 bg-[#E2D86A]/15 text-[#F4EC8A]',
      headerBgClass: 'bg-[#D4C94E] hover:bg-[#C6BA40] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/75',
      rowBgClass: 'bg-[#17170F] hover:bg-[#1E1E13] text-white',
      squareClass: 'bg-[#D4C94E]',
      accentTextClass: 'text-[#E2D86A]',
      statusClass: 'text-[#E2D86A]',
      primaryButtonClass: 'bg-[#D4C94E] text-[#070A0D] hover:bg-[#C6BA40]',
      ...DARK_BASE_COMMON,
    };
  }

  // MEKANİK ARIZA -> Industrial cyan-blue
  if (norm.includes('MEKANİK') || norm.includes('MEKANIK')) {
    return {
      cardClass: 'bg-[#0E1719] border-[#4CB8C4]/75 text-white',
      focusHeaderClass:
        'border-[#22D3EE]/55 bg-gradient-to-r from-[#0C2127] via-[#0F1B20] to-[#0B1418] shadow-[0_0_22px_rgba(34,211,238,0.18)] hover:border-[#22D3EE]/80',
      waitingCardClass:
        'border border-[#38BDF8]/45 bg-gradient-to-br from-[#0B2028] via-[#0E1920] to-[#0A1217] shadow-[0_0_14px_rgba(56,189,248,0.10)] hover:border-[#38BDF8]/75',
      waitingBadgeClass:
        'border-[#38BDF8]/40 bg-[#38BDF8]/15 text-[#7DD3FC]',
      headerBgClass: 'bg-[#4CB8C4] hover:bg-[#3FA8B4] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/75',
      rowBgClass: 'bg-[#0E1719] hover:bg-[#132023] text-white',
      squareClass: 'bg-[#4CB8C4]',
      accentTextClass: 'text-[#67CCD6]',
      statusClass: 'text-[#67CCD6]',
      primaryButtonClass: 'bg-[#4CB8C4] text-[#070A0D] hover:bg-[#3FA8B4]',
      ...DARK_BASE_COMMON,
    };
  }

  // İŞ GÜVENLİĞİ !!! / İSG -> Crimson safety alert
  if (
    norm.includes('GÜVENL') ||
    norm.includes('GUVENL') ||
    norm.includes('İSG') ||
    norm.includes('ISG')
  ) {
    return {
      cardClass: 'bg-[#1B1011] border-[#C84343]/75 text-white',
      focusHeaderClass:
        'border-[#E06C6C]/55 bg-gradient-to-r from-[#251012] via-[#1C1011] to-[#140C0D] shadow-[0_0_22px_rgba(224,108,108,0.18)] hover:border-[#E06C6C]/80',
      waitingCardClass:
        'border border-[#F87171]/50 bg-gradient-to-br from-[#2A1013] via-[#1F0F11] to-[#160B0C] shadow-[0_0_15px_rgba(248,113,113,0.12)] hover:border-[#F87171]/80',
      waitingBadgeClass:
        'border-[#F87171]/45 bg-[#EF4444]/18 text-[#FCA5A5]',
      headerBgClass: 'bg-[#C84343] hover:bg-[#B63838] text-white',
      headerTextClass: 'text-white',
      headerMutedClass: 'text-white/85',
      rowBgClass: 'bg-[#1B1011] hover:bg-[#241416] text-white',
      squareClass: 'bg-[#C84343]',
      accentTextClass: 'text-[#E06C6C]',
      statusClass: 'text-[#E06C6C]',
      primaryButtonClass: 'bg-[#C84343] text-white hover:bg-[#B63838]',
      ...DARK_BASE_COMMON,
    };
  }

  // PLANLI BAKIM KODU -> Warm amber-orange
  if (norm.includes('PLANLI')) {
    return {
      cardClass: 'bg-[#1A150E] border-[#D49342]/75 text-white',
      focusHeaderClass:
        'border-[#E2A85C]/55 bg-gradient-to-r from-[#241A0D] via-[#1B150E] to-[#14100B] shadow-[0_0_22px_rgba(226,168,92,0.16)] hover:border-[#E2A85C]/80',
      waitingCardClass:
        'border border-[#F59E0B]/45 bg-gradient-to-br from-[#261A0B] via-[#1C140C] to-[#140F09] shadow-[0_0_14px_rgba(245,158,11,0.10)] hover:border-[#F59E0B]/75',
      waitingBadgeClass:
        'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FCD34D]',
      headerBgClass: 'bg-[#D49342] hover:bg-[#C48435] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/75',
      rowBgClass: 'bg-[#1A150E] hover:bg-[#231B12] text-white',
      squareClass: 'bg-[#D49342]',
      accentTextClass: 'text-[#E2A85C]',
      statusClass: 'text-[#E2A85C]',
      primaryButtonClass: 'bg-[#D49342] text-[#070A0D] hover:bg-[#C48435]',
      ...DARK_BASE_COMMON,
    };
  }

  // TEKRAR EDEN ARIZA !!!! -> Orchid / magenta
  if (norm.includes('TEKRAR') || norm.includes('EKRAR')) {
    return {
      cardClass: 'bg-[#181118] border-[#C47BC4]/75 text-white',
      focusHeaderClass:
        'border-[#D698D6]/55 bg-gradient-to-r from-[#211221] via-[#191119] to-[#130D13] shadow-[0_0_22px_rgba(214,152,214,0.16)] hover:border-[#D698D6]/80',
      waitingCardClass:
        'border border-[#E879F9]/45 bg-gradient-to-br from-[#241026] via-[#1A0F1D] to-[#130B15] shadow-[0_0_14px_rgba(232,121,249,0.11)] hover:border-[#E879F9]/75',
      waitingBadgeClass:
        'border-[#E879F9]/40 bg-[#D946EF]/15 text-[#F5D0FE]',
      headerBgClass: 'bg-[#C47BC4] hover:bg-[#B56BB5] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/75',
      rowBgClass: 'bg-[#181118] hover:bg-[#211721] text-white',
      squareClass: 'bg-[#C47BC4]',
      accentTextClass: 'text-[#D698D6]',
      statusClass: 'text-[#D698D6]',
      primaryButtonClass: 'bg-[#C47BC4] text-[#070A0D] hover:bg-[#B56BB5]',
      ...DARK_BASE_COMMON,
    };
  }

  // BAKIM HAKKINDA -> Cool slate-blue
  if (norm.includes('HAKKINDA') || norm.includes('BAKIM HAK')) {
    return {
      cardClass: 'bg-[#16181B] border-[#B5BCC4]/75 text-white',
      focusHeaderClass:
        'border-[#CBD2D9]/45 bg-gradient-to-r from-[#1A1D21] via-[#16181B] to-[#111316] shadow-[0_0_18px_rgba(203,210,217,0.12)] hover:border-[#CBD2D9]/70',
      waitingCardClass:
        'border border-[#94A3B8]/45 bg-gradient-to-br from-[#17202B] via-[#131922] to-[#0E1319] shadow-[0_0_14px_rgba(148,163,184,0.10)] hover:border-[#CBD5E1]/75',
      waitingBadgeClass:
        'border-[#94A3B8]/40 bg-[#64748B]/20 text-[#E2E8F0]',
      headerBgClass: 'bg-[#B5BCC4] hover:bg-[#C3C9D0] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/75',
      rowBgClass: 'bg-[#16181B] hover:bg-[#1E2126] text-white',
      squareClass: 'bg-[#B5BCC4]',
      accentTextClass: 'text-[#CBD2D9]',
      statusClass: 'text-[#CBD2D9]',
      primaryButtonClass: 'bg-[#B5BCC4] text-[#070A0D] hover:bg-[#C3C9D0]',
      ...DARK_BASE_COMMON,
    };
  }

  // Default -> Distinct sky-cyan surface
  return {
    cardClass: 'bg-[#14171A] border-[#4CAEC0]/75 text-white',
    focusHeaderClass:
      'border-[#4CAEC0]/55 bg-gradient-to-r from-[#0D1E23] via-[#11171B] to-[#0D1317] shadow-[0_0_20px_rgba(76,174,192,0.15)] hover:border-[#4CAEC0]/80',
    waitingCardClass:
      'border border-[#22D3EE]/45 bg-gradient-to-br from-[#0B1F25] via-[#0E181D] to-[#0A1216] shadow-[0_0_14px_rgba(34,211,238,0.10)] hover:border-[#22D3EE]/75',
    waitingBadgeClass:
      'border-[#22D3EE]/40 bg-[#22D3EE]/15 text-[#A5F3FC]',
    headerBgClass: 'bg-[#4CAEC0] hover:bg-[#3F9FB0] text-[#070A0D]',
    headerTextClass: 'text-[#070A0D]',
    headerMutedClass: 'text-[#070A0D]/75',
    rowBgClass: 'bg-[#14171A] hover:bg-[#191D21] text-white',
    squareClass: 'bg-[#4CAEC0]',
    accentTextClass: 'text-[#6AC4D4]',
    statusClass: 'text-[#6AC4D4]',
    primaryButtonClass: 'bg-[#4CAEC0] text-[#070A0D] hover:bg-[#3F9FB0]',
    ...DARK_BASE_COMMON,
  };
}

export interface JobTypePushStyle {
  colorHex: string;
  dot: string;
  bannerBgClass: string;
  bannerBorderClass: string;
}

export function getJobTypePushStyle(
  jobType: string | null | undefined,
): JobTypePushStyle {
  const norm = (jobType ?? '').trim().toLocaleUpperCase('tr-TR');

  // ELEKTRİK ARIZA -> Warm golden yellow
  if (norm.includes('ELEKTRİK') || norm.includes('ELEKTRIK')) {
    return {
      colorHex: '#D4C94E',
      dot: '🟡',
      bannerBgClass: 'bg-[#211E0B]/95',
      bannerBorderClass: 'border-[#E2D86A]/85',
    };
  }

  // MEKANİK ARIZA -> Industrial cyan-blue
  if (norm.includes('MEKANİK') || norm.includes('MEKANIK')) {
    return {
      colorHex: '#4CB8C4',
      dot: '🔵',
      bannerBgClass: 'bg-[#0A1E24]/95',
      bannerBorderClass: 'border-[#4CB8C4]/85',
    };
  }

  // İŞ GÜVENLİĞİ / İSG -> Crimson safety alert
  if (
    norm.includes('GÜVENL') ||
    norm.includes('GUVENL') ||
    norm.includes('İSG') ||
    norm.includes('ISG')
  ) {
    return {
      colorHex: '#C84343',
      dot: '🔴',
      bannerBgClass: 'bg-[#260B0F]/95',
      bannerBorderClass: 'border-[#EF4444]/85',
    };
  }

  // PLANLI BAKIM -> Warm amber-orange
  if (norm.includes('PLANLI')) {
    return {
      colorHex: '#D49342',
      dot: '🟠',
      bannerBgClass: 'bg-[#25180A]/95',
      bannerBorderClass: 'border-[#F59E0B]/85',
    };
  }

  // TEKRAR EDEN ARIZA -> Orchid / magenta
  if (norm.includes('TEKRAR') || norm.includes('EKRAR')) {
    return {
      colorHex: '#C47BC4',
      dot: '🟣',
      bannerBgClass: 'bg-[#210E22]/95',
      bannerBorderClass: 'border-[#E879F9]/85',
    };
  }

  // BAKIM HAKKINDA -> Cool slate
  if (norm.includes('HAKKINDA') || norm.includes('BAKIM HAK')) {
    return {
      colorHex: '#B5BCC4',
      dot: '⚪',
      bannerBgClass: 'bg-[#171A1F]/95',
      bannerBorderClass: 'border-[#CBD2D9]/80',
    };
  }

  // Default -> Sky-cyan
  return {
    colorHex: '#4CAEC0',
    dot: '🔵',
    bannerBgClass: 'bg-[#0C1C22]/95',
    bannerBorderClass: 'border-[#22D3EE]/80',
  };
}
