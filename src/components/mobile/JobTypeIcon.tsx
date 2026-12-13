import {
  CalendarClock,
  ClipboardList,
  Repeat,
  ShieldAlert,
  Wrench,
  Zap,
} from 'lucide-react';

interface JobTypeIconProps {
  jobType: string | null | undefined;
  className?: string;
}

export function JobTypeIcon({ jobType, className = 'h-7 w-7' }: JobTypeIconProps) {
  const norm = (jobType ?? '').trim().toLocaleUpperCase('tr-TR');

  if (norm.includes('ELEKTRİK') || norm.includes('ELEKTRIK')) {
    return <Zap className={className} aria-hidden="true" />;
  }
  if (norm.includes('MEKANİK') || norm.includes('MEKANIK')) {
    return <Wrench className={className} aria-hidden="true" />;
  }
  if (
    norm.includes('GÜVENL') ||
    norm.includes('GUVENL') ||
    norm.includes('İSG') ||
    norm.includes('ISG')
  ) {
    return <ShieldAlert className={className} aria-hidden="true" />;
  }
  if (norm.includes('TEKRAR') || norm.includes('EKRAR')) {
    return <Repeat className={className} aria-hidden="true" />;
  }
  if (norm.includes('PLANLI')) {
    return <CalendarClock className={className} aria-hidden="true" />;
  }
  return <ClipboardList className={className} aria-hidden="true" />;
}
