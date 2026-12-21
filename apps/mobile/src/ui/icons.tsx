import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName =
  | "download"
  | "todo"
  | "back"
  | "forward"
  | "close"
  | "more"
  | "plus"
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
  | "pencil";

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
      {name === "download" ? <Path d="M12 4v11M7 11l5 5 5-5M5 20h14" /> : null}
      {name === "todo" ? (
        <>
          <Rect x={4} y={4} width={16} height={16} rx={3} />
          <Path d="M8.5 12l2.5 2.5 4.5-5" />
        </>
      ) : null}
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
