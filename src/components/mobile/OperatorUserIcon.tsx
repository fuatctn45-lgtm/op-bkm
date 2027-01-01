interface OperatorUserIconProps {
  className?: string;
  color?: string;
  strokeWidth?: number;
}

/**
 * Outlined head-and-shoulders operator silhouette with transparent background
 * and configurable stroke color (matched to the user's reference shape).
 */
export function OperatorUserIcon({
  className = 'h-3.5 w-3.5 shrink-0',
  color = 'currentColor',
  strokeWidth = 2,
}: OperatorUserIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 21.2C3 18.5 4.6 17.1 7.1 16.3L9.3 15.5C9.8 15.2 10 14.6 10 13.7V12.5C9.4 12 8.9 11.3 8.7 10.4C8.1 10.3 7.7 9.6 7.7 8.7C7.7 8 8 7.5 8.4 7.4C8.2 5.8 8.3 4.3 9.2 3.3C10.1 2.3 11.5 2 12.8 2.2C13.7 2.3 14.3 2.6 14.8 3.1C15.8 3.4 16.3 4.4 16.2 5.8L16 7.4C16.4 7.5 16.7 8 16.7 8.7C16.7 9.6 16.3 10.3 15.7 10.4C15.5 11.3 15 12 14.4 12.5V13.7C14.4 14.6 14.6 15.2 15.1 15.5L17.3 16.3C19.8 17.1 21.4 18.5 21.4 21.2Z" />
    </svg>
  );
}
