import type { SVGProps } from "react";

// Line icons for the flyover controls: 24px grid, 1.8 stroke, inherit the text colour.

function Icon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      {children}
    </svg>
  );
}

export const PlayIcon = () => (
  <Icon>
    <path d="M7 5.5v13l11-6.5z" fill="currentColor" stroke="none" />
  </Icon>
);
export const PauseIcon = () => (
  <Icon>
    <path d="M8 5v14M16 5v14" strokeWidth="2.6" />
  </Icon>
);
export const ReplayIcon = () => (
  <Icon>
    <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />
  </Icon>
);
export const MusicIcon = () => (
  <Icon>
    <path d="M9 18V6l10-2v12" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </Icon>
);
export const VoiceIcon = () => (
  <Icon>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </Icon>
);
export const ViewIcon = () => (
  <Icon>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Icon>
);
export const CaptionsIcon = () => (
  <Icon>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="M7 10h10M7 14h6" />
  </Icon>
);
export const ShareIcon = () => (
  <Icon>
    <path d="M12 15V4M8 8l4-4 4 4" />
    <path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
  </Icon>
);
export const UploadIcon = () => (
  <Icon>
    <path d="M12 4v11M8 8l4-4 4 4" />
    <path d="M4 18h16" />
  </Icon>
);
export const ChevronIcon = () => (
  <Icon width="14" height="14">
    <path d="M6 9l6 6 6-6" />
  </Icon>
);
export const FilmIcon = () => (
  <Icon>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M7 6v12M17 6v12M3 10h4M3 14h4M17 10h4M17 14h4" />
  </Icon>
);
export const PeakIcon = () => (
  <Icon>
    <path d="M3 19l6.5-11 3.5 6 2-3 6 8z" />
    <path d="M9.5 8l1.5 2.5" />
  </Icon>
);
export const BootIcon = () => (
  <Icon width="30" height="30">
    <path d="M6 3h5v6l5 2.5c2.5 1.2 4 2.6 4 4.5v2H4V3z" />
    <path d="M4 18v3h16v-3M9 12h2M9 15h3" />
  </Icon>
);
export const ClockIcon = () => (
  <Icon width="24" height="24">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icon>
);
export const PinIcon = () => (
  <Icon width="24" height="24">
    <path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" />
    <circle cx="12" cy="10" r="2.2" />
  </Icon>
);
export const CameraIcon = ({ size = 18 }: { size?: number }) => (
  <Icon width={size} height={size}>
    <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
    <circle cx="12" cy="13" r="3.2" />
  </Icon>
);
