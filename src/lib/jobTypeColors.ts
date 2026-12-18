export interface JobTypeCardTheme {
  cardClass: string;
  focusHeaderClass: string;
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

  // ELEKTRİK ARIZA -> Softened muted yellow
  if (norm.includes('ELEKTRİK') || norm.includes('ELEKTRIK')) {
    return {
      cardClass: 'bg-[#17170F] border-[#D4C94E]/75 text-white',
      focusHeaderClass:
        'border-[#E2D86A]/55 bg-gradient-to-r from-[#201E0C] via-[#18170D] to-[#11120B] shadow-[0_0_22px_rgba(226,216,106,0.16)] hover:border-[#E2D86A]/80',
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

  // MEKANİK ARIZA -> Softened muted cyan
  if (norm.includes('MEKANİK') || norm.includes('MEKANIK')) {
    return {
      cardClass: 'bg-[#0E1719] border-[#4CB8C4]/75 text-white',
      focusHeaderClass:
        'border-[#22D3EE]/55 bg-gradient-to-r from-[#0C2127] via-[#0F1B20] to-[#0B1418] shadow-[0_0_22px_rgba(34,211,238,0.18)] hover:border-[#22D3EE]/80',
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

  // İŞ GÜVENLİĞİ !!! / İSG -> Softened muted crimson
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

  // PLANLI BAKIM KODU -> Softened muted amber-orange
  if (norm.includes('PLANLI')) {
    return {
      cardClass: 'bg-[#1A150E] border-[#D49342]/75 text-white',
      focusHeaderClass:
        'border-[#E2A85C]/55 bg-gradient-to-r from-[#241A0D] via-[#1B150E] to-[#14100B] shadow-[0_0_22px_rgba(226,168,92,0.16)] hover:border-[#E2A85C]/80',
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

  // TEKRAR EDEN ARIZA !!!! -> Softened muted orchid/magenta
  if (norm.includes('TEKRAR') || norm.includes('EKRAR')) {
    return {
      cardClass: 'bg-[#181118] border-[#C47BC4]/75 text-white',
      focusHeaderClass:
        'border-[#D698D6]/55 bg-gradient-to-r from-[#211221] via-[#191119] to-[#130D13] shadow-[0_0_22px_rgba(214,152,214,0.16)] hover:border-[#D698D6]/80',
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

  // BAKIM HAKKINDA -> Softened cool silver-gray
  if (norm.includes('HAKKINDA') || norm.includes('BAKIM HAK')) {
    return {
      cardClass: 'bg-[#16181B] border-[#B5BCC4]/75 text-white',
      focusHeaderClass:
        'border-[#CBD2D9]/45 bg-gradient-to-r from-[#1A1D21] via-[#16181B] to-[#111316] shadow-[0_0_18px_rgba(203,210,217,0.12)] hover:border-[#CBD2D9]/70',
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

  // Default softened cyan accent header with obsidian dark child rows
  return {
    cardClass: 'bg-[#14171A] border-[#4CAEC0]/75 text-white',
    focusHeaderClass:
      'border-[#4CAEC0]/55 bg-gradient-to-r from-[#0D1E23] via-[#11171B] to-[#0D1317] shadow-[0_0_20px_rgba(76,174,192,0.15)] hover:border-[#4CAEC0]/80',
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
