import { type ReactElement } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";

import { useTheme, type Palette } from "@/theme";

import { Drift, Float } from "../motion";

/** The size every scene is drawn at. It is scaled to fill its box and kept on the ground line. */
const BOX = "0 0 360 130";
const FIT = "xMidYMax slice";

interface Drawing {
  still: (c: Palette) => ReactElement;
  /** The one part that moves. It stands still when reduce motion is on. */
  moving: (c: Palette) => ReactElement;
  motion: "bob" | "drift";
}

const cloud = (x: number, y: number, c: Palette, s = 1) => (
  <Path
    transform={`translate(${x} ${y}) scale(${s})`}
    d="M8 20 C-2 20 -2 7 9 8 C11 -2 27 -2 30 7 C42 4 45 20 34 20 Z"
    fill={c.white}
  />
);
const tree = (x: number, y: number, c: Palette, s = 1) => (
  <G transform={`translate(${x} ${y}) scale(${s})`}>
    <Rect x={-1.5} y={-8} width={3} height={9} fill={c.ink} />
    <Path d="M0 -42 L12 -8 H-12 Z" fill={c.success} />
  </G>
);
const coin = (x: number, y: number, c: Palette) => (
  <G key={`${x}-${y}`}>
    <Ellipse cx={x} cy={y + 4} rx={19} ry={6} fill={c.ink} />
    <Ellipse cx={x} cy={y} rx={19} ry={6} fill={c.gold} stroke={c.ink} strokeWidth={2} />
  </G>
);

// Original drawings in the app's own colours. The bottom edge is cut by the wave drawn over it.
const drawings = {
  /** Sea, tall islands and a sailing boat. */
  bay: {
    still: (c) => (
      <>
        <Circle cx={262} cy={50} r={24} fill={c.vermilion} />
        {cloud(40, 14, c)}
        {cloud(190, 22, c, 0.7)}
        <Path d="M-10 100 C6 58 22 38 42 42 C62 46 64 78 78 100 Z" fill={c.matcha} />
        <Path d="M288 100 C298 60 312 34 334 40 C352 46 356 76 372 100 Z" fill={c.matcha} />
        <Path d="M52 100 C62 60 80 28 104 34 C126 40 126 76 140 100 Z" fill={c.success} />
        <Path d="M226 100 C232 80 244 66 258 70 C272 74 276 88 284 100 Z" fill={c.success} />
        <Rect x={0} y={98} width={360} height={32} fill={c.indigo} />
        <Path
          d="M20 108 h26 M250 107 h34 M318 114 h22 M96 116 h20"
          stroke={c.white}
          strokeOpacity={0.55}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      </>
    ),
    moving: (c) => (
      <>
        <Path d="M180 100 V52" stroke={c.ink} strokeWidth={2.5} />
        <Path d="M183 54 C206 62 212 82 206 97 L183 97 Z" fill={c.gold} />
        <Path d="M177 62 C162 70 158 84 160 97 L177 97 Z" fill={c.vermilion} />
        <Path d="M150 100 H214 L204 113 H161 Z" fill={c.ink} />
      </>
    ),
    motion: "bob",
  },
  /** A road over the hills with a van on it. */
  road: {
    still: (c) => (
      <>
        <Circle cx={74} cy={38} r={20} fill={c.gold} />
        {cloud(232, 10, c)}
        <Path d="M0 92 C60 44 118 50 170 82 S 300 36 360 74 V130 H0 Z" fill={c.matcha} />
        <Path d="M0 112 C70 84 130 92 190 104 S 310 88 360 98 V130 H0 Z" fill={c.success} />
        {tree(32, 98, c, 0.8)}
        {tree(52, 96, c, 0.6)}
        {tree(322, 92, c, 0.9)}
        <Path
          d="M0 114 C80 102 150 106 210 112 S 320 106 360 108"
          fill="none"
          stroke={c.ink}
          strokeWidth={11}
        />
        <Path
          d="M0 114 C80 102 150 106 210 112 S 320 106 360 108"
          fill="none"
          stroke={c.gold}
          strokeWidth={1.8}
          strokeDasharray="10 9"
        />
        <Path d="M262 92 V62" stroke={c.ink} strokeWidth={3} />
        <Path
          d="M250 58 H278 L286 65 L278 72 H250 Z"
          fill={c.white}
          stroke={c.ink}
          strokeWidth={2}
        />
      </>
    ),
    moving: (c) => (
      <>
        <Path
          d="M104 98 V76 C104 70 108 67 114 67 H150 C160 67 166 76 167 85 V98 Z"
          fill={c.vermilion}
        />
        <Path d="M104 86 H167 V98 H104 Z" fill={c.white} />
        <Rect x={110} y={72} width={14} height={11} rx={2} fill={c.indigo} />
        <Rect x={128} y={72} width={14} height={11} rx={2} fill={c.indigo} />
        <Path d="M146 72 H152 C157 74 159 79 160 83 H146 Z" fill={c.indigo} />
        <Rect
          x={112}
          y={60}
          width={30}
          height={7}
          rx={2}
          fill={c.gold}
          stroke={c.ink}
          strokeWidth={1.5}
        />
        <Circle cx={118} cy={99} r={6} fill={c.ink} />
        <Circle cx={152} cy={99} r={6} fill={c.ink} />
        <Circle cx={118} cy={99} r={2.2} fill={c.white} />
        <Circle cx={152} cy={99} r={2.2} fill={c.white} />
      </>
    ),
    motion: "drift",
  },
  /** A folded map with a route and a pin. */
  map: {
    still: (c) => (
      <>
        <Path d="M20 118 L62 44 L142 60 L128 124 Z" fill={c.matcha} />
        <Path d="M142 60 L222 42 L236 122 L128 124 Z" fill={c.white} />
        <Path d="M222 42 L300 58 L346 116 L236 122 Z" fill={c.matcha} />
        <Path d="M96 52 C104 76 76 92 84 122 L112 123 C104 96 132 82 124 57 Z" fill={c.indigo} />
        <Path
          d="M238 46 L262 121 M248 80 L330 96 M150 84 L230 78"
          stroke={c.chipOff}
          strokeWidth={3}
        />
        <Path
          d="M58 102 C96 74 132 110 172 92 S 232 78 258 96"
          fill="none"
          stroke={c.vermilion}
          strokeWidth={3.5}
          strokeDasharray="3 8"
          strokeLinecap="round"
        />
        <Circle cx={58} cy={102} r={6} fill={c.gold} stroke={c.ink} strokeWidth={2.5} />
        <Circle cx={172} cy={92} r={5} fill={c.gold} stroke={c.ink} strokeWidth={2.5} />
        <Ellipse cx={258} cy={98} rx={10} ry={3.5} fill={c.ink} fillOpacity={0.25} />
      </>
    ),
    moving: (c) => (
      <>
        <Path
          d="M258 94 C240 72 236 64 236 54 A22 22 0 0 1 280 54 C280 64 276 72 258 94 Z"
          fill={c.vermilion}
        />
        <Circle cx={258} cy={53} r={8.5} fill={c.white} />
      </>
    ),
    motion: "bob",
  },
  /** A plane over the clouds, with its trail. */
  flight: {
    still: (c) => (
      <>
        <Circle cx={300} cy={42} r={22} fill={c.gold} />
        <Path
          d="M-6 102 C50 96 88 82 132 62"
          fill="none"
          stroke={c.indigo}
          strokeWidth={3}
          strokeDasharray="2 9"
          strokeLinecap="round"
        />
        {cloud(36, 26, c, 0.9)}
        {cloud(258, 62, c, 1.1)}
        <Path
          d="M0 114 C24 92 54 98 66 108 C84 86 124 90 134 108 C156 92 190 96 200 110 C222 90 258 94 270 108 C292 92 336 94 360 112 V130 H0 Z"
          fill={c.matcha}
        />
        <Path
          d="M0 126 C30 108 70 112 90 122 C120 106 160 112 180 122 C214 106 250 112 274 122 C300 112 334 112 360 122 V130 H0 Z"
          fill={c.white}
        />
      </>
    ),
    moving: (c) => (
      <G transform="rotate(-16 190 56)">
        <Path d="M140 52 L128 32 H138 L156 48 Z" fill={c.vermilion} />
        <Path
          d="M134 50 H222 C236 50 244 56 246 61 C242 67 234 68 222 68 H158 C146 68 138 60 134 50 Z"
          fill={c.white}
          stroke={c.ink}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <Path d="M184 62 L160 92 H174 L212 62 Z" fill={c.indigo} />
        <Path d="M192 50 L178 30 H188 L212 50 Z" fill={c.indigo} />
        <Path
          d="M230 55 H238 M168 57 H172 M180 57 H184 M192 57 H196 M204 57 H208"
          stroke={c.ink}
          strokeWidth={3}
          strokeLinecap="round"
        />
      </G>
    ),
    motion: "bob",
  },
  /** Coins, a note and a glass of coffee on a table. */
  coins: {
    still: (c) => (
      <>
        <Rect x={0} y={102} width={360} height={28} fill={c.matcha} />
        <G transform="rotate(-7 124 88)">
          <Rect x={76} y={66} width={98} height={44} rx={5} fill={c.success} />
          <Rect
            x={82}
            y={72}
            width={86}
            height={32}
            rx={3}
            fill="none"
            stroke={c.matcha}
            strokeWidth={2}
          />
          <Circle cx={125} cy={88} r={10} fill={c.matcha} />
        </G>
        {[110, 103, 96, 89, 82].map((y) => coin(210, y, c))}
        {[110, 103, 96].map((y) => coin(252, y, c))}
        <Path
          d="M292 62 H334 L329 112 H297 Z"
          fill={c.white}
          stroke={c.ink}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <Path d="M294.5 80 H331.5 L328.5 110 H297.5 Z" fill={c.ink} />
        <Path d="M293 70 H333 L331.5 81 H294.5 Z" fill={c.gold} />
        <Path
          d="M22 114 L30 60 H62 L58 114 L51 109 L44 114 L36 109 L29 114 Z"
          fill={c.white}
          stroke={c.ink}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <Path
          d="M36 72 H54 M35 82 H53 M34 92 H46"
          stroke={c.muted}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      </>
    ),
    moving: (c) => (
      <>
        <Circle cx={231} cy={40} r={15} fill={c.gold} stroke={c.ink} strokeWidth={2.5} />
        <Path
          d="M231 31 L233.6 37 L240 37.6 L235 42 L236.5 48.5 L231 45 L225.5 48.5 L227 42 L222 37.6 L228.4 37 Z"
          fill={c.vermilion}
        />
      </>
    ),
    motion: "bob",
  },
  /** A camera, a notebook and photos drying on a line. */
  memories: {
    still: (c) => (
      <>
        <Path d="M0 18 C100 38 260 38 360 16" fill="none" stroke={c.ink} strokeWidth={2} />
        <Rect x={0} y={104} width={360} height={26} fill={c.matcha} />
        <G transform="rotate(5 84 56)">
          <Rect
            x={62}
            y={30}
            width={44}
            height={50}
            rx={3}
            fill={c.white}
            stroke={c.chipOff}
            strokeWidth={1.5}
          />
          <Rect x={67} y={35} width={34} height={31} fill={c.indigo} />
          <Path d="M67 66 L79 48 L88 58 L94 52 L101 66 Z" fill={c.matcha} />
          <Circle cx={92} cy={43} r={4} fill={c.gold} />
          <Rect x={81} y={25} width={6} height={12} rx={1.5} fill={c.vermilion} />
        </G>
        <G transform="rotate(8 288 54)">
          <Rect
            x={266}
            y={28}
            width={44}
            height={50}
            rx={3}
            fill={c.white}
            stroke={c.chipOff}
            strokeWidth={1.5}
          />
          <Rect x={271} y={33} width={34} height={31} fill={c.gold} />
          <Path d="M271 64 V54 C280 48 296 48 305 56 V64 Z" fill={c.success} />
          <Circle cx={288} cy={45} r={6} fill={c.vermilion} />
          <Rect x={285} y={23} width={6} height={12} rx={1.5} fill={c.indigo} />
        </G>
        <Path d="M20 112 L32 92 H98 L92 112 Z" fill={c.vermilion} />
        <Path d="M26 108 L36 88 H98 L92 108 Z" fill={c.white} stroke={c.ink} strokeWidth={2} />
        <Path d="M46 95 H86 M43 101 H76" stroke={c.muted} strokeWidth={2} strokeLinecap="round" />
        <Rect x={146} y={72} width={84} height={44} rx={8} fill={c.ink} />
        <Path d="M168 72 L174 62 H202 L208 72 Z" fill={c.ink} />
        <Rect x={146} y={82} width={84} height={9} fill={c.vermilion} />
        <Circle cx={188} cy={94} r={17} fill={c.white} />
        <Circle cx={188} cy={94} r={12} fill={c.indigo} />
        <Circle cx={183} cy={89} r={3.5} fill={c.white} />
        <Circle cx={219} cy={77} r={3} fill={c.gold} />
      </>
    ),
    moving: (c) => (
      <Path
        d="M222 34 L225 46 L237 49 L225 52 L222 64 L219 52 L207 49 L219 46 Z M246 60 L247.5 66 L253 67.5 L247.5 69 L246 75 L244.5 69 L239 67.5 L244.5 66 Z"
        fill={c.gold}
        stroke={c.ink}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    ),
    motion: "bob",
  },
  /** Tents under the trees and a fire. */
  camp: {
    still: (c) => (
      <>
        <Path d="M300 22 A17 17 0 1 0 318 44 A14 14 0 0 1 300 22 Z" fill={c.gold} />
        <Path d="M0 96 C80 74 150 88 210 92 S 320 78 360 88 V130 H0 Z" fill={c.matcha} />
        {tree(24, 98, c, 1.2)}
        {tree(52, 96, c, 0.9)}
        {tree(338, 96, c, 1.3)}
        {tree(312, 94, c, 0.9)}
        <Path d="M70 112 L112 54 L154 112 Z" fill={c.vermilion} />
        <Path d="M112 54 L154 112 H126 Z" fill={c.ink} fillOpacity={0.18} />
        <Path d="M112 72 L126 112 H98 Z" fill={c.ink} />
        <Path d="M218 112 L254 62 L290 112 Z" fill={c.indigo} />
        <Path d="M254 78 L266 112 H242 Z" fill={c.gold} />
        <Path
          d="M172 114 L202 106 M172 106 L202 114"
          stroke={c.ink}
          strokeWidth={5}
          strokeLinecap="round"
        />
      </>
    ),
    moving: (c) => (
      <>
        <Path
          d="M187 72 C200 86 203 94 198 103 C194 108 180 108 176 103 C171 95 179 90 187 72 Z"
          fill={c.vermilion}
        />
        <Path d="M187 88 C193 95 194 99 191 104 H183 C180 99 182 95 187 88 Z" fill={c.gold} />
      </>
    ),
    motion: "bob",
  },
  /** Speech bubbles between paper lanterns. */
  chat: {
    still: (c) => (
      <>
        <Path d="M0 10 C90 30 270 30 360 8" fill="none" stroke={c.ink} strokeWidth={2} />
        {(
          [
            [44, 18, c.vermilion],
            [318, 17, c.gold],
          ] as const
        ).map(([x, y, fill]) => (
          <G key={x}>
            <Path
              d={`M${x} ${y} V${y + 8} M${x} ${y + 36} V${y + 46}`}
              stroke={c.ink}
              strokeWidth={2}
            />
            <Ellipse cx={x} cy={y + 22} rx={17} ry={14} fill={fill} />
            <Path
              d={`M${x} ${y + 8} V${y + 36} M${x - 8} ${y + 10} C${x - 13} ${y + 18} ${x - 13} ${y + 26} ${x - 8} ${y + 34} M${x + 8} ${y + 10} C${x + 13} ${y + 18} ${x + 13} ${y + 26} ${x + 8} ${y + 34}`}
              fill="none"
              stroke={c.ink}
              strokeOpacity={0.35}
              strokeWidth={1.5}
            />
          </G>
        ))}
        <Path d="M0 112 C80 100 280 100 360 112 V130 H0 Z" fill={c.matcha} />
        <Path
          d="M84 46 H172 A12 12 0 0 1 184 58 V84 A12 12 0 0 1 172 96 H112 L94 112 V96 H84 A12 12 0 0 1 72 84 V58 A12 12 0 0 1 84 46 Z"
          fill={c.indigo}
        />
        <Path d="M92 64 H162 M92 78 H138" stroke={c.white} strokeWidth={5} strokeLinecap="round" />
      </>
    ),
    moving: (c) => (
      <>
        <Path
          d="M206 58 H270 A12 12 0 0 1 282 70 V92 A12 12 0 0 1 270 104 H262 V118 L246 104 H206 A12 12 0 0 1 194 92 V70 A12 12 0 0 1 206 58 Z"
          fill={c.white}
          stroke={c.ink}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <Circle cx={220} cy={81} r={5} fill={c.vermilion} />
        <Circle cx={238} cy={81} r={5} fill={c.gold} />
        <Circle cx={256} cy={81} r={5} fill={c.success} />
      </>
    ),
    motion: "bob",
  },
  /** A guesthouse with lit windows. */
  inn: {
    still: (c) => (
      <>
        {cloud(18, 22, c, 0.9)}
        <Path d="M0 100 C60 74 110 84 150 96 S 300 70 360 92 V130 H0 Z" fill={c.matcha} />
        <Rect x={114} y={62} width={132} height={54} fill={c.white} />
        <Path d="M100 66 C118 58 126 46 132 34 H228 C234 46 242 58 260 66 Z" fill={c.vermilion} />
        <Path d="M108 62 H252" stroke={c.ink} strokeOpacity={0.25} strokeWidth={3} />
        {[126, 210].map((x) => (
          <G key={x}>
            <Rect
              x={x}
              y={74}
              width={24}
              height={22}
              rx={2}
              fill={c.gold}
              stroke={c.ink}
              strokeWidth={2.5}
            />
            <Path d={`M${x + 12} 74 V96 M${x} 85 H${x + 24}`} stroke={c.ink} strokeWidth={2} />
          </G>
        ))}
        <Path d="M167 116 V84 A13 13 0 0 1 193 84 V116 Z" fill={c.indigo} />
        <Circle cx={187} cy={101} r={2} fill={c.gold} />
        <Rect x={104} y={114} width={152} height={5} fill={c.ink} />
        {tree(70, 112, c, 1.1)}
        {tree(292, 108, c, 1.25)}
        {tree(318, 106, c, 0.9)}
      </>
    ),
    moving: (c) => (
      <Path
        d="M296 18 A15 15 0 1 0 312 38 A12.5 12.5 0 0 1 296 18 Z M330 22 L331.5 27 L336 28.5 L331.5 30 L330 35 L328.5 30 L324 28.5 L328.5 27 Z"
        fill={c.gold}
        stroke={c.ink}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    ),
    motion: "bob",
  },
  /** Market stalls with striped awnings. */
  market: {
    still: (c) => (
      <>
        <Path d="M0 104 H360 V130 H0 Z" fill={c.matcha} />
        {(
          [
            [44, c.vermilion],
            [206, c.indigo],
          ] as const
        ).map(([x, fill]) => (
          <G key={x}>
            <Path d={`M${x + 6} 56 V114 M${x + 104} 56 V114`} stroke={c.ink} strokeWidth={4} />
            <Path d={`M${x + 8} 34 H${x + 102} L${x + 110} 58 H${x} Z`} fill={fill} />
            <Path
              d={`M${x + 26} 34 L${x + 22} 58 H${x + 44} L${x + 45} 34 Z M${x + 64} 34 L${x + 66} 58 H${x + 88} L${x + 84} 34 Z`}
              fill={c.white}
            />
            <Path
              d={`M${x} 58 a11 9 0 0 0 22 0 a11 9 0 0 0 22 0 a11 9 0 0 0 22 0 a11 9 0 0 0 22 0 a11 9 0 0 0 22 0 Z`}
              fill={fill}
            />
            <Rect x={x + 4} y={90} width={102} height={24} rx={3} fill={c.ink} />
          </G>
        ))}
        <Circle cx={66} cy={84} r={7} fill={c.vermilion} />
        <Circle cx={80} cy={84} r={7} fill={c.gold} />
        <Circle cx={94} cy={84} r={7} fill={c.vermilion} />
        <Path d="M110 78 H140 C140 88 134 91 125 91 S 110 88 110 78 Z" fill={c.white} />
        <Path d="M114 77 C118 70 132 70 136 77 Z" fill={c.success} />
        <Path d="M226 90 V74 H240 V90 Z" fill={c.success} />
        <Path d="M246 90 V70 H258 V90 Z" fill={c.gold} />
        <Path d="M268 90 C268 78 296 78 296 90 Z" fill={c.vermilion} />
      </>
    ),
    moving: (c) => (
      <Path
        d="M120 62 C114 55 126 51 120 44 M131 62 C125 55 137 51 131 44"
        fill="none"
        stroke={c.muted}
        strokeWidth={2.5}
        strokeLinecap="round"
      />
    ),
    motion: "bob",
  },
  /** A letterbox with post arriving. */
  mailbox: {
    still: (c) => (
      <>
        {cloud(258, 14, c, 1.1)}
        {cloud(30, 34, c, 0.8)}
        <Path d="M0 106 C70 88 150 98 210 104 S 320 92 360 100 V130 H0 Z" fill={c.matcha} />
        {tree(306, 104, c, 1.1)}
        {tree(332, 102, c, 0.8)}
        <Rect x={124} y={84} width={9} height={36} fill={c.ink} />
        <Path
          d="M88 88 V66 A20 20 0 0 1 108 46 H164 A20 20 0 0 1 184 66 V88 Z"
          fill={c.vermilion}
        />
        <Path d="M88 88 V66 A20 20 0 0 1 128 66 V88 Z" fill={c.ink} />
        <Path
          d="M164 60 V38 H180 V47 H168"
          fill={c.gold}
          stroke={c.ink}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <Rect x={96} y={68} width={30} height={16} rx={2} fill={c.white} />
      </>
    ),
    moving: (c) => (
      <G transform="rotate(10 236 58)">
        <Rect
          x={210}
          y={42}
          width={52}
          height={34}
          rx={4}
          fill={c.white}
          stroke={c.ink}
          strokeWidth={2.5}
        />
        <Path
          d="M212 45 L236 62 L260 45"
          fill="none"
          stroke={c.ink}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <Path d="M216 73 H228 M234 73 H246" stroke={c.vermilion} strokeWidth={3} />
      </G>
    ),
    motion: "drift",
  },
  /** A packed suitcase with a lock on it. */
  vault: {
    still: (c) => (
      <>
        <Rect x={0} y={106} width={360} height={24} fill={c.matcha} />
        <Path
          d="M160 48 V36 A7 7 0 0 1 167 29 H203 A7 7 0 0 1 210 36 V48"
          fill="none"
          stroke={c.ink}
          strokeWidth={6}
        />
        <Rect x={122} y={46} width={126} height={70} rx={10} fill={c.indigo} />
        <Path d="M146 46 V116 M224 46 V116" stroke={c.gold} strokeWidth={8} />
        <Circle cx={168} cy={64} r={8} fill={c.vermilion} />
        <Rect
          x={196}
          y={94}
          width={18}
          height={12}
          rx={2}
          fill={c.matcha}
          transform="rotate(-10 205 100)"
        />
        <Path d="M44 114 C40 88 50 70 66 70 S 92 88 88 114 Z" fill={c.success} />
        <Path d="M56 72 V60 H76 V72" fill="none" stroke={c.success} strokeWidth={5} />
        <Rect x={52} y={88} width={28} height={18} rx={5} fill={c.gold} />
        <Path
          d="M278 114 L286 78 H322 L330 114 Z"
          fill={c.white}
          stroke={c.ink}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <Path d="M294 78 V72 A10 10 0 0 1 314 72 V78" fill="none" stroke={c.ink} strokeWidth={3} />
      </>
    ),
    moving: (c) => (
      <>
        <Path d="M176 82 V75 A9 9 0 0 1 194 75 V82" fill="none" stroke={c.ink} strokeWidth={4} />
        <Rect
          x={170}
          y={81}
          width={30}
          height={23}
          rx={5}
          fill={c.gold}
          stroke={c.ink}
          strokeWidth={2.5}
        />
        <Path d="M185 89 V96" stroke={c.ink} strokeWidth={4} strokeLinecap="round" />
      </>
    ),
    motion: "bob",
  },
  /** Hot air balloons over the hills. */
  balloon: {
    still: (c) => (
      <>
        {cloud(24, 40, c)}
        {cloud(292, 52, c, 0.9)}
        <Path d="M0 106 C60 72 120 82 172 100 S 300 74 360 96 V130 H0 Z" fill={c.matcha} />
        <Path d="M0 120 C90 98 170 108 240 114 S 330 108 360 112 V130 H0 Z" fill={c.success} />
        <G transform="translate(0 12)">
          <Path
            d="M272 14 A19 19 0 0 1 291 33 C291 45 281 51 278 58 H266 C263 51 253 45 253 33 A19 19 0 0 1 272 14 Z"
            fill={c.indigo}
          />
          <Path d="M272 14 C280 24 280 46 275 58 H269 C264 46 264 24 272 14 Z" fill={c.gold} />
          <Rect x={266} y={64} width={12} height={8} rx={2} fill={c.ink} />
        </G>
      </>
    ),
    moving: (c) => (
      <G transform="translate(0 14)">
        <Path
          d="M160 6 A33 33 0 0 1 193 39 C193 58 176 68 171 80 H149 C144 68 127 58 127 39 A33 33 0 0 1 160 6 Z"
          fill={c.vermilion}
        />
        <Path d="M160 6 C176 20 176 58 166 80 H154 C144 58 144 20 160 6 Z" fill={c.white} />
        <Path d="M151 80 L154 90 M169 80 L166 90" stroke={c.ink} strokeWidth={2} />
        <Rect x={151} y={89} width={18} height={13} rx={3} fill={c.ink} />
      </G>
    ),
    motion: "bob",
  },
  /** A train crossing a viaduct. */
  train: {
    still: (c) => (
      <>
        <Circle cx={86} cy={36} r={20} fill={c.gold} />
        {cloud(212, 10, c)}
        <Path d="M0 92 L62 38 L104 78 L150 30 L214 88 L262 50 L360 98 V130 H0 Z" fill={c.matcha} />
        <Path
          d="M150 30 L166 45 L156 50 L148 44 L139 41 Z M62 38 L75 50 L63 52 L52 47 Z"
          fill={c.white}
        />
        <Path d="M0 84 H360 V94 H0 Z" fill={c.indigo} />
        <Path
          d="M0 94 H360 V130 H344 V116 A16 18 0 0 0 312 116 V130 H296 V116 A16 18 0 0 0 264 116 V130 H248 V116 A16 18 0 0 0 216 116 V130 H200 V116 A16 18 0 0 0 168 116 V130 H152 V116 A16 18 0 0 0 120 116 V130 H104 V116 A16 18 0 0 0 72 116 V130 H56 V116 A16 18 0 0 0 24 116 V130 H0 Z"
          fill={c.indigo}
        />
      </>
    ),
    moving: (c) => (
      <>
        <Rect x={84} y={60} width={52} height={22} rx={3} fill={c.vermilion} />
        <Rect x={140} y={60} width={52} height={22} rx={3} fill={c.vermilion} />
        <Path d="M196 60 H226 C240 60 248 70 250 82 H196 Z" fill={c.vermilion} />
        {[90, 106, 122, 146, 162, 178, 202].map((x) => (
          <Rect key={x} x={x} y={65} width={10} height={8} rx={1.5} fill={c.white} />
        ))}
        <Path d="M218 65 H227 C234 65 238 69 240 73 H218 Z" fill={c.white} />
        <Path d="M84 78 H249" stroke={c.gold} strokeWidth={2.5} />
      </>
    ),
    motion: "drift",
  },
} satisfies Record<string, Drawing>;

export type SceneName = keyof typeof drawings;
export const sceneNames = Object.keys(drawings) as SceneName[];

export interface SceneProps {
  name: SceneName;
  height?: number;
  /** The colour below the scene. Its bottom edge is cut in a wave of this colour. */
  ground?: string;
  style?: StyleProp<ViewStyle>;
}

/** A drawn landscape as wide as its parent, with one part that gently moves. Decoration only. */
export function Scene({ name, height = 120, ground, style }: SceneProps) {
  const { colors: theme, scheme } = useTheme();
  // In dark the hills go dark with the page, the sun turns into a bright moon and clouds turn grey.
  const colors =
    scheme === "dark" ? { ...theme, gold: theme.goldBright, white: theme.muted } : theme;
  const { still, moving, motion } = drawings[name];
  const layer = { position: "absolute", left: 0, right: 0, top: 0, height } as const;
  const top = (
    <Svg width="100%" height={height} viewBox={BOX} preserveAspectRatio={FIT}>
      {moving(colors)}
    </Svg>
  );
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[{ height, overflow: "hidden" }, style]}
    >
      <Svg width="100%" height={height} viewBox={BOX} preserveAspectRatio={FIT}>
        {still(colors)}
      </Svg>
      {motion === "bob" ? (
        <Float tilt={0} style={layer}>
          {top}
        </Float>
      ) : (
        <Drift style={layer}>{top}</Drift>
      )}
      <WaveEdge color={ground ?? colors.washi} />
    </View>
  );
}

/** Cuts the bottom of a picture in a soft wave, so it runs into what is below without a hard edge. */
export function WaveEdge({ color, height = 14 }: { color: string; height?: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ position: "absolute", left: 0, right: 0, bottom: -1, height }}
    >
      <Svg width="100%" height={height} viewBox="0 0 360 14" preserveAspectRatio="none">
        <Path d="M0 6 C50 16 100 -2 180 6 S 310 14 360 3 V14 H0 Z" fill={color} />
      </Svg>
    </View>
  );
}
