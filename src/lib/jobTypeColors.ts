export interface JobTypeCardTheme {
  cardClass: string;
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

  // ELEKTRİK ARIZA -> Solid #FFFF00
  if (norm.includes('ELEKTRİK') || norm.includes('ELEKTRIK')) {
    return {
      cardClass: 'bg-[#17170D] border-[#FFFF00] text-white',
      headerBgClass: 'bg-[#FFFF00] hover:bg-[#F2F200] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/80',
      rowBgClass: 'bg-[#17170D] hover:bg-[#1E1D10] text-white',
      squareClass: 'bg-[#FFFF00]',
      accentTextClass: 'text-[#FFFF00]',
      statusClass: 'text-[#FFFF00]',
      primaryButtonClass: 'bg-[#FFFF00] text-[#070A0D] hover:bg-[#FFFF00]/90',
      ...DARK_BASE_COMMON,
    };
  }

  // MEKANİK ARIZA -> Solid #00FFFF
  if (norm.includes('MEKANİK') || norm.includes('MEKANIK')) {
    return {
      cardClass: 'bg-[#0D1719] border-[#00FFFF] text-white',
      headerBgClass: 'bg-[#00FFFF] hover:bg-[#00EBEB] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/80',
      rowBgClass: 'bg-[#0D1719] hover:bg-[#122124] text-white',
      squareClass: 'bg-[#00FFFF]',
      accentTextClass: 'text-[#00FFFF]',
      statusClass: 'text-[#00FFFF]',
      primaryButtonClass: 'bg-[#00FFFF] text-[#070A0D] hover:bg-[#00FFFF]/90',
      ...DARK_BASE_COMMON,
    };
  }

  // İŞ GÜVENLİĞİ !!! / İSG -> Solid #FF0000
  if (
    norm.includes('GÜVENL') ||
    norm.includes('GUVENL') ||
    norm.includes('İSG') ||
    norm.includes('ISG')
  ) {
    return {
      cardClass: 'bg-[#1D0D0F] border-[#FF0000] text-white',
      headerBgClass: 'bg-[#FF0000] hover:bg-[#E60000] text-white',
      headerTextClass: 'text-white',
      headerMutedClass: 'text-white/90',
      rowBgClass: 'bg-[#1D0D0F] hover:bg-[#271114] text-white',
      squareClass: 'bg-[#FF0000]',
      accentTextClass: 'text-[#FF4D4D]',
      statusClass: 'text-[#FF4D4D]',
      primaryButtonClass: 'bg-[#FF0000] text-white hover:bg-[#E00000]',
      ...DARK_BASE_COMMON,
    };
  }

  // PLANLI BAKIM KODU -> Solid #FFA500
  if (norm.includes('PLANLI')) {
    return {
      cardClass: 'bg-[#1B140C] border-[#FFA500] text-white',
      headerBgClass: 'bg-[#FFA500] hover:bg-[#F09B00] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/80',
      rowBgClass: 'bg-[#1B140C] hover:bg-[#241B10] text-white',
      squareClass: 'bg-[#FFA500]',
      accentTextClass: 'text-[#FFA500]',
      statusClass: 'text-[#FFA500]',
      primaryButtonClass: 'bg-[#FFA500] text-[#070A0D] hover:bg-[#FFA500]/90',
      ...DARK_BASE_COMMON,
    };
  }

  // TEKRAR EDEN ARIZA !!!! -> Solid #FF91FF
  if (norm.includes('TEKRAR') || norm.includes('EKRAR')) {
    return {
      cardClass: 'bg-[#1A101A] border-[#FF91FF] text-white',
      headerBgClass: 'bg-[#FF91FF] hover:bg-[#F580F5] text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/80',
      rowBgClass: 'bg-[#1A101A] hover:bg-[#241624] text-white',
      squareClass: 'bg-[#FF91FF]',
      accentTextClass: 'text-[#FF91FF]',
      statusClass: 'text-[#FF91FF]',
      primaryButtonClass: 'bg-[#FF91FF] text-[#070A0D] hover:bg-[#FF91FF]/90',
      ...DARK_BASE_COMMON,
    };
  }

  // BAKIM HAKKINDA -> Solid #E8E8E8
  if (norm.includes('HAKKINDA') || norm.includes('BAKIM HAK')) {
    return {
      cardClass: 'bg-[#17191C] border-[#E8E8E8] text-white',
      headerBgClass: 'bg-[#E8E8E8] hover:bg-white text-[#070A0D]',
      headerTextClass: 'text-[#070A0D]',
      headerMutedClass: 'text-[#070A0D]/80',
      rowBgClass: 'bg-[#17191C] hover:bg-[#202328] text-white',
      squareClass: 'bg-[#E8E8E8]',
      accentTextClass: 'text-[#E8E8E8]',
      statusClass: 'text-[#E8E8E8]',
      primaryButtonClass: 'bg-[#E8E8E8] text-[#070A0D] hover:bg-white',
      ...DARK_BASE_COMMON,
    };
  }

  // Default solid cyan accent header with obsidian dark child rows
  return {
    cardClass: 'bg-[#14171A] border-[#22D3EE] text-white',
    headerBgClass: 'bg-[#22D3EE] hover:bg-[#1EC4DE] text-[#070A0D]',
    headerTextClass: 'text-[#070A0D]',
    headerMutedClass: 'text-[#070A0D]/80',
    rowBgClass: 'bg-[#14171A] hover:bg-[#191D21] text-white',
    squareClass: 'bg-[#22D3EE]',
    accentTextClass: 'text-[#22D3EE]',
    statusClass: 'text-[#22D3EE]',
    primaryButtonClass: 'bg-[#22D3EE] text-[#070A0D] hover:bg-[#22D3EE]/90',
    ...DARK_BASE_COMMON,
  };
}
