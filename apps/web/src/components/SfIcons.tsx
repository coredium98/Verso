export type SfIconName =
  | "sidebar.left"
  | "sidebar.right"
  | "square.grid.2x2"
  | "photo.on.rectangle"
  | "folder"
  | "slider.horizontal.3"
  | "arrow.clockwise"
  | "arrow.uturn.backward"
  | "ellipsis"
  | "plus"
  | "calendar"
  | "mappin.and.ellipse"
  | "person.crop.circle"
  | "sparkles"
  | "chevron.left"
  | "chevron.right"
  | "pencil"
  | "text.bubble"
  | "xmark"
  | "doc.on.doc"
  | "magnifyingglass"
  | "gearshape"
  | "arrow.down.circle"
  | "info.circle"
  | "list.bullet"
  | "rectangle.split.3x1"
  | "squares.below.rectangle"
  | "mic"
  | "stop.fill"
  | "square.and.arrow.up"
  | "trash"
  | "play.fill"
  | "pause.fill"
  | "heart.fill"
  | "star.fill"
  | "checkmark"
  | "crop"
  | "rotate.left"
  | "wand.and.stars"
  | "person.crop.square"
  | "checkmark.circle"
  | "eye"
  | "lock";

export function SfIcon({
  name,
  size = 15,
  className,
}: {
  name: SfIconName;
  size?: number;
  className?: string;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };

  switch (name) {
    case "sidebar.left":
      return (
        <svg {...common}>
          <rect x="2.5" y="3.5" width="15" height="13" rx="2.4" />
          <line x1="7.4" y1="3.5" x2="7.4" y2="16.5" />
          <line x1="4.6" y1="6.8" x2="5.8" y2="6.8" />
          <line x1="4.6" y1="9.5" x2="5.8" y2="9.5" />
        </svg>
      );
    case "sidebar.right":
      return (
        <svg {...common}>
          <rect x="2.5" y="3.5" width="15" height="13" rx="2.4" />
          <line x1="12.6" y1="3.5" x2="12.6" y2="16.5" />
          <line x1="14.2" y1="6.8" x2="15.4" y2="6.8" />
          <line x1="14.2" y1="9.5" x2="15.4" y2="9.5" />
        </svg>
      );
    case "square.grid.2x2":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="5.8" height="5.8" rx="1.5" />
          <rect x="11.2" y="3" width="5.8" height="5.8" rx="1.5" />
          <rect x="3" y="11.2" width="5.8" height="5.8" rx="1.5" />
          <rect x="11.2" y="11.2" width="5.8" height="5.8" rx="1.5" />
        </svg>
      );
    case "photo.on.rectangle":
      return (
        <svg {...common}>
          <rect x="2.6" y="4" width="14.8" height="12" rx="2.2" />
          <circle cx="7" cy="8" r="1.2" />
          <path d="M3.4 14l3.8-3.6 2.7 2.5 2.4-2.2 4.3 3.3" />
        </svg>
      );
    case "folder":
      return (
        <svg {...common}>
          <path d="M2.5 5.4A1.9 1.9 0 0 1 4.4 3.5h3.2l1.6 1.8h6.4a1.9 1.9 0 0 1 1.9 1.9v7.4a1.9 1.9 0 0 1-1.9 1.9H4.4a1.9 1.9 0 0 1-1.9-1.9V5.4z" />
        </svg>
      );
    case "slider.horizontal.3":
      return (
        <svg {...common}>
          <line x1="3" y1="5.5" x2="17" y2="5.5" />
          <circle cx="7.5" cy="5.5" r="1.6" fill="var(--color-bg-tray)" />
          <line x1="3" y1="10" x2="17" y2="10" />
          <circle cx="13" cy="10" r="1.6" fill="var(--color-bg-tray)" />
          <line x1="3" y1="14.5" x2="17" y2="14.5" />
          <circle cx="8.5" cy="14.5" r="1.6" fill="var(--color-bg-tray)" />
        </svg>
      );
    case "arrow.clockwise":
      return (
        <svg {...common}>
          <path d="M16.2 10a6.2 6.2 0 1 1-1.6-4.2" />
          <path d="M15.8 3.6v2.8h-2.8" />
        </svg>
      );
    case "arrow.uturn.backward":
      return (
        <svg {...common}>
          <path d="M6.4 4.8L3.4 7.8l3 3" />
          <path d="M3.8 7.8h8.1a4.1 4.1 0 1 1 0 8.2H8.2" />
        </svg>
      );
    case "ellipsis":
      return (
        <svg {...common}>
          <circle cx="4.5" cy="10" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="10" cy="10" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="10" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common}>
          <line x1="10" y1="4" x2="10" y2="16" />
          <line x1="4" y1="10" x2="16" y2="10" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <rect x="2.8" y="4" width="14.4" height="13" rx="2.2" />
          <line x1="6.4" y1="2.4" x2="6.4" y2="5.2" />
          <line x1="13.6" y1="2.4" x2="13.6" y2="5.2" />
          <line x1="2.8" y1="8.2" x2="17.2" y2="8.2" />
        </svg>
      );
    case "mappin.and.ellipse":
      return (
        <svg {...common}>
          <path d="M10 15.8s4.4-3.7 4.4-7.4a4.4 4.4 0 1 0-8.8 0c0 3.7 4.4 7.4 4.4 7.4z" />
          <circle cx="10" cy="8.4" r="1.5" />
        </svg>
      );
    case "person.crop.circle":
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="7.2" />
          <circle cx="10" cy="8" r="2.3" />
          <path d="M5.4 15.2a5.4 5.4 0 0 1 9.2 0" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...common}>
          <path d="M10 2.6l1.4 4.2 4.2 1.4-4.2 1.4L10 13.8l-1.4-4.2-4.2-1.4 4.2-1.4L10 2.6z" />
          <path d="M15.4 13.4l.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6.6-1.8z" />
        </svg>
      );
    case "chevron.left":
      return (
        <svg {...common}>
          <path d="M12.5 5l-5 5 5 5" />
        </svg>
      );
    case "chevron.right":
      return (
        <svg {...common}>
          <path d="M7.5 5l5 5-5 5" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="4" y="9" width="12" height="8" rx="2" />
          <path d="M6.5 9V6.5a3.5 3.5 0 0 1 7 0V9" />
        </svg>
      );
    case "pencil":
      return (
        <svg {...common}>
          <path d="M4 16l1-4 8.5-8.5a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2L8 15l-4 1z" />
        </svg>
      );
    case "text.bubble":
      return (
        <svg {...common}>
          <path d="M4.5 3.5h11a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H10l-3.5 3v-3h-2a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2z" />
          <line x1="6" y1="7.3" x2="14" y2="7.3" />
          <line x1="6" y1="10.3" x2="11.5" y2="10.3" />
        </svg>
      );
    case "xmark":
      return (
        <svg {...common}>
          <line x1="5" y1="5" x2="15" y2="15" />
          <line x1="15" y1="5" x2="5" y2="15" />
        </svg>
      );
    case "doc.on.doc":
      return (
        <svg {...common}>
          <rect x="6.5" y="6.5" width="9.5" height="10.5" rx="1.8" />
          <path d="M4.8 13.5H4.2A1.7 1.7 0 0 1 2.5 11.8V4.2A1.7 1.7 0 0 1 4.2 2.5h6.6a1.7 1.7 0 0 1 1.7 1.7v.6" />
        </svg>
      );
    case "magnifyingglass":
      return (
        <svg {...common}>
          <circle cx="8.8" cy="8.8" r="5.3" />
          <path d="M12.8 12.8L16.8 16.8" />
        </svg>
      );
    case "gearshape":
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="2.8" />
          <path d="M10 2.6v2.1M10 15.3v2.1M2.6 10h2.1M15.3 10h2.1M4.8 4.8l1.5 1.5M13.7 13.7l1.5 1.5M15.2 4.8l-1.5 1.5M6.3 13.7l-1.5 1.5" />
        </svg>
      );
    case "arrow.down.circle":
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="7.2" />
          <path d="M10 6.5v6.5M7.2 10.4L10 13.2l2.8-2.8" />
        </svg>
      );
    case "info.circle":
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="7.2" />
          <line x1="10" y1="9" x2="10" y2="13.8" />
          <circle cx="10" cy="6.5" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      );
    case "list.bullet":
      return (
        <svg {...common}>
          <circle cx="4" cy="5.5" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="4" cy="10" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="4" cy="14.5" r="0.9" fill="currentColor" stroke="none" />
          <line x1="7.2" y1="5.5" x2="16.8" y2="5.5" />
          <line x1="7.2" y1="10" x2="16.8" y2="10" />
          <line x1="7.2" y1="14.5" x2="16.8" y2="14.5" />
        </svg>
      );
    case "rectangle.split.3x1":
      return (
        <svg {...common}>
          <rect x="2.6" y="4" width="14.8" height="12" rx="2.2" />
          <line x1="7.6" y1="4" x2="7.6" y2="16" />
          <line x1="12.4" y1="4" x2="12.4" y2="16" />
        </svg>
      );
    case "squares.below.rectangle":
      return (
        <svg {...common}>
          <rect x="3.2" y="3.5" width="13.6" height="8.5" rx="2" />
          <rect
            x="3.2"
            y="14.5"
            width="2.2"
            height="2"
            rx="0.5"
            fill="currentColor"
            stroke="none"
          />
          <rect
            x="6.7"
            y="14.5"
            width="2.2"
            height="2"
            rx="0.5"
            fill="currentColor"
            stroke="none"
          />
          <rect
            x="10.2"
            y="14.5"
            width="2.2"
            height="2"
            rx="0.5"
            fill="currentColor"
            stroke="none"
          />
          <rect
            x="13.7"
            y="14.5"
            width="2.2"
            height="2"
            rx="0.5"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "mic":
      return (
        <svg {...common}>
          <rect x="7.5" y="2.5" width="5" height="9" rx="2.5" />
          <path d="M4.8 9.2a5.2 5.2 0 0 0 10.4 0" />
          <line x1="10" y1="14.5" x2="10" y2="17.5" />
          <line x1="7.2" y1="17.5" x2="12.8" y2="17.5" />
        </svg>
      );
    case "stop.fill":
      return (
        <svg {...common}>
          <rect x="5" y="5" width="10" height="10" rx="2" fill="currentColor" />
        </svg>
      );
    case "checkmark":
      return (
        <svg {...common}>
          <polyline points="5.5,10.4 8.7,13.6 14.6,6.8" />
        </svg>
      );
    case "crop":
      return (
        <svg {...common}>
          <path d="M5.5 2v12.5H18" />
          <path d="M2 5.5h12.5V18" />
        </svg>
      );
    case "rotate.left":
      return (
        <svg {...common}>
          <rect x="3" y="7.6" width="9.8" height="9.8" rx="1.8" />
          <path d="M17 10.2V7.4a3.2 3.2 0 0 0-3.2-3.2H9.6" />
          <path d="M11.8 1.8L9.4 4.2l2.4 2.4" />
        </svg>
      );
    case "wand.and.stars":
      return (
        <svg {...common}>
          <path d="M3 17l8.6-8.6" />
          <path d="M13 2.4v3M11.5 3.9h3" />
          <path d="M16.6 8.2v2.6M15.3 9.5h2.6" />
          <path d="M6.4 4.4v2.4M5.2 5.6h2.4" />
        </svg>
      );
    case "person.crop.square":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="14" height="14" rx="2.4" />
          <circle cx="10" cy="8.4" r="2.3" />
          <path d="M5.6 16.6a4.8 4.8 0 0 1 8.8 0" />
        </svg>
      );
    case "checkmark.circle":
      return (
        <svg {...common}>
          <circle cx="10" cy="10" r="7.2" />
          <path d="M6.9 10.3l2.2 2.2 4.1-4.7" />
        </svg>
      );
    case "eye":
      return (
        <svg {...common}>
          <path d="M1.8 10S4.8 4.8 10 4.8 18.2 10 18.2 10 15.2 15.2 10 15.2 1.8 10 1.8 10z" />
          <circle cx="10" cy="10" r="2.3" />
        </svg>
      );
    case "trash":
      return (
        <svg {...common}>
          <path d="M3.5 5.4h13" />
          <path d="M7.6 5.2V3.6a1 1 0 0 1 1-1h2.8a1 1 0 0 1 1 1v1.6" />
          <path d="M5 5.6l.8 10.4a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L15 5.6" />
        </svg>
      );
    case "play.fill":
      return (
        <svg {...common}>
          <path d="M6 3.6v12.8L16.4 10z" fill="currentColor" />
        </svg>
      );
    case "heart.fill":
      return (
        <svg {...common}>
          <path
            d="M10 16.8S3 12.6 3 7.7A3.7 3.7 0 0 1 10 6a3.7 3.7 0 0 1 7 1.7c0 4.9-7 9.1-7 9.1z"
            fill="currentColor"
          />
        </svg>
      );
    case "star.fill":
      return (
        <svg {...common}>
          <path
            d="M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z"
            fill="currentColor"
          />
        </svg>
      );
    case "pause.fill":
      return (
        <svg {...common}>
          <rect x="5" y="3.8" width="3.4" height="12.4" rx="0.8" fill="currentColor" />
          <rect x="11.6" y="3.8" width="3.4" height="12.4" rx="0.8" fill="currentColor" />
        </svg>
      );
    case "square.and.arrow.up":
      return (
        <svg {...common}>
          <path d="M10 12.2V2.8" />
          <path d="M6.8 6l3.2-3.2L13.2 6" />
          <path d="M5.2 9.5H4.4A1.4 1.4 0 0 0 3 10.9v5.2a1.4 1.4 0 0 0 1.4 1.4h11.2a1.4 1.4 0 0 0 1.4-1.4v-5.2a1.4 1.4 0 0 0-1.4-1.4h-.8" />
        </svg>
      );
  }
}
