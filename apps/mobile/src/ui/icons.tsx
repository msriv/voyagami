import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName =
  | "hourglass"
  | "download"
  | "todo"
  | "back"
  | "forward"
  | "close"
  | "more"
  | "plus"
  | "minus"
  | "check"
  | "home"
  | "globe"
  | "compass"
  | "book"
  | "people"
  | "person"
  | "up"
  | "down"
  | "trash"
  | "send"
  | "share"
  | "pin"
  | "map"
  | "calendar"
  | "ticket"
  | "wallet"
  | "bed"
  | "star"
  | "sparkle"
  | "film"
  | "play"
  | "pencil"
  | "camera"
  | "chat"
  | "bell"
  | "sliders"
  | "lock"
  | "help"
  | "food"
  | "train"
  | "plane"
  | "car"
  | "ship"
  | "signOut"
  | "phone"
  | "search"
  | "open"
  | "poll"
  | "flag"
  | "clock"
  | "bag"
  | "refresh"
  | "route"
  | "block"
  | "crown"
  | "heart"
  | "bookmark"
  | "sun";

// Stroke icons on a 24x24 grid, paths from design/boards/Main.dc.html. Bundled so no icon font is needed.
export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      importantForAccessibility="no-hide-descendants"
    >
      {name === "minus" ? <Path d="M5 12h14" /> : null}
      {name === "download" ? <Path d="M12 4v11M7 11l5 5 5-5M5 20h14" /> : null}
      {name === "hourglass" ? (
        <Path d="M6 3h12M6 21h12M7.5 3v3.5c0 2.500 4.500 4 4.500 5.500s-4.500 3-4.500 5.500V21M16.500 3v3.500c0 2.500-4.500 4-4.500 5.500s4.500 3 4.500 5.500V21" />
      ) : null}
      {name === "todo" ? (
        <>
          <Rect x={4} y={4} width={16} height={16} rx={3} />
          <Path d="M8.5 12l2.5 2.5 4.5-5" />
        </>
      ) : null}
      {name === "camera" ? (
        <>
          <Path d="M4 8h3.5L9 5.500h6L16.5 8H20a1 1 0 0 1 1 1v9.500a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
          <Circle cx={12} cy={13.5} r={3.5} />
        </>
      ) : null}
      {name === "chat" ? (
        <Path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
      ) : null}
      {name === "bell" ? <Path d="M6 17V11a6 6 0 0 1 12 0v6l2 1.500H4zM10 21h4" /> : null}
      {name === "sliders" ? (
        <Path d="M4 8h8M17 8h3M4 16h3M12 16h8M14.5 8m-2.5 0a2.5 2.500 0 1 0 5 0a2.5 2.5 0 1 0-5 0M9.500 16m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0" />
      ) : null}
      {name === "lock" ? (
        <>
          <Rect x={5} y={10.5} width={14} height={10} rx={3} />
          <Path d="M8 10.500V8a4 4 0 0 1 8 0v2.500M12 14.500v2" />
        </>
      ) : null}
      {name === "help" ? (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M9.5 9.500a2.5 2.5 0 1 1 3.5 2.300c-.7.3-1 .8-1 1.700M12 16.800h.01" />
        </>
      ) : null}
      {name === "food" ? (
        <Path d="M4 11h16a8 8 0 0 1-5 7.400V20H9v-1.600A8 8 0 0 1 4 11zM14 11l6-7M11 11l5-7" />
      ) : null}
      {name === "train" ? (
        <>
          <Rect x={5} y={3} width={14} height={14} rx={3} />
          <Path d="M5 11h14M9 14h.01M15 14h.01M8 17l-2 4M16 17l2 4" />
        </>
      ) : null}
      {name === "plane" ? (
        <Path d="M10.5 13.500L4 12l-1-2 8 .500L14.5 5c1-1.5 3-2 4-1.500s.5 2.5-1 4L14 11l2.5 7-2 1-4-5.500zM10.5 13.500L7 17l-2.5-.5" />
      ) : null}
      {name === "car" ? (
        <>
          <Path d="M4 16v-3.500l2-5a2 2 0 0 1 2-1.500h8a2 2 0 0 1 2 1.500l2 5V16zM5 12h14M4 16v2.500h3V16M17 16v2.500h3V16" />
        </>
      ) : null}
      {name === "ship" ? <Path d="M3 14h18l-2.5 5h-13zM6 14V9h12v5M9 9V5h6v4" /> : null}
      {name === "signOut" ? <Path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" /> : null}
      {name === "phone" ? (
        <>
          <Rect x={7} y={3} width={10} height={18} rx={2.5} />
          <Path d="M11 18h2" />
        </>
      ) : null}
      {name === "search" ? (
        <>
          <Circle cx={11} cy={11} r={6.5} />
          <Path d="M16 16l4.5 4.5" />
        </>
      ) : null}
      {name === "open" ? <Path d="M8 6h10v10M18 6L6 18" /> : null}
      {name === "poll" ? <Path d="M4 20V11M10 20V5M16 20v-7M21 20H3" /> : null}
      {name === "flag" ? <Path d="M6 21V4h12l-3 4.5 3 4.500H6" /> : null}
      {name === "clock" ? (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M12 7v5l3.5 2" />
        </>
      ) : null}
      {name === "sun" ? (
        <>
          <Circle cx={12} cy={12} r={4} />
          <Path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
        </>
      ) : null}
      {name === "bag" ? <Path d="M5 8h14l1 12H4zM8.5 8V7a3.5 3.5 0 0 1 7 0v1" /> : null}
      {name === "refresh" ? (
        <Path d="M4 12a8 8 0 0 1 14-5.300L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.300L4 15M4 20v-5h5" />
      ) : null}
      {name === "route" ? (
        <>
          <Circle cx={6} cy={18} r={2.5} />
          <Circle cx={18} cy={6} r={2.5} />
          <Path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" />
        </>
      ) : null}
      {name === "block" ? (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M5.8 5.800l12.4 12.4" />
        </>
      ) : null}
      {name === "bookmark" ? <Path d="M6.500 4h11v16.500L12 16.300l-5.500 4.200z" /> : null}
      {name === "heart" ? (
        <Path d="M12 20.500C5 15.500 3 12 3 8.700A4.700 4.700 0 0 1 12 6.700a4.700 4.700 0 0 1 9 2c0 3.300-2 6.800-9 11.800z" />
      ) : null}
      {name === "crown" ? <Path d="M4 18h16M4.5 15L3 7l5 3.500L12 5l4 5.500L21 7l-1.5 8z" /> : null}
      {name === "pencil" ? <Path d="M4 20l1-4L16.5 4.5l3 3L8 19zM14 7l3 3" /> : null}
      {name === "up" ? <Path d="M5 15l7-7 7 7" /> : null}
      {name === "down" ? <Path d="M5 9l7 7 7-7" /> : null}
      {name === "trash" ? <Path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /> : null}
      {name === "send" ? <Path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" /> : null}
      {name === "share" ? <Path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7" /> : null}
      {name === "pin" ? (
        <>
          <Path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
          <Circle cx={12} cy={9.5} r={2.5} />
        </>
      ) : null}
      {name === "map" ? (
        <Path d="M9 4L3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4zM9 4v13M15 6.5v13" />
      ) : null}
      {name === "calendar" ? (
        <>
          <Rect x={3.5} y={5} width={17} height={15} rx={3} />
          <Path d="M3.5 10h17M8 3v4M16 3v4" />
        </>
      ) : null}
      {name === "ticket" ? (
        <Path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h18v-2a2 2 0 0 1 0-4 2 2 0 0 1 0-4V6H3zM14 6v12" />
      ) : null}
      {name === "wallet" ? (
        <>
          <Path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1V7zM4 7l11-3v3" />
          <Circle cx={16} cy={13.5} r={1} />
        </>
      ) : null}
      {name === "bed" ? <Path d="M3 18V6M3 13h18v5M21 13a3 3 0 0 0-3-3h-7v3M7 11.5h.01" /> : null}
      {name === "star" ? (
        <Path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
      ) : null}
      {name === "sparkle" ? (
        <Path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
      ) : null}
      {name === "film" ? (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={3} />
          <Path d="M10 9.5v5l4-2.5z" />
        </>
      ) : null}
      {name === "play" ? <Path d="M8 5v14l11-7z" /> : null}
      {name === "back" ? <Path d="M15 5l-7 7 7 7" /> : null}
      {name === "forward" ? <Path d="M9 5l7 7-7 7" /> : null}
      {name === "close" ? <Path d="M6 6l12 12M18 6L6 18" /> : null}
      {name === "plus" ? <Path d="M12 5v14M5 12h14" /> : null}
      {name === "check" ? <Path d="M5 12.5l4.5 4.5L19 7.5" /> : null}
      {name === "more" ? (
        <>
          <Circle cx={5} cy={12} r={1} />
          <Circle cx={12} cy={12} r={1} />
          <Circle cx={19} cy={12} r={1} />
        </>
      ) : null}
      {name === "home" ? (
        <Path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
      ) : null}
      {name === "globe" ? (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M3 12h18M12 3c3 2.6 4 5.6 4 9s-1 6.4-4 9c-3-2.6-4-5.6-4-9s1-6.4 4-9z" />
        </>
      ) : null}
      {name === "compass" ? (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M15.5 8.5l-2 5-5 2 2-5z" />
        </>
      ) : null}
      {name === "book" ? (
        <>
          <Path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
          <Path d="M5 17a3 3 0 0 1 3-3h11" />
        </>
      ) : null}
      {name === "people" || name === "person" ? (
        <>
          <Circle cx={name === "person" ? 12 : 9} cy={8} r={4} />
          <Path
            d={
              name === "person"
                ? "M5 21v-1a7 7 0 0 1 14 0v1"
                : "M2 21v-1a6 6 0 0 1 12 0v1M16 4a4 4 0 0 1 0 8M22 21v-1a6 6 0 0 0-3-5"
            }
          />
        </>
      ) : null}
    </Svg>
  );
}
