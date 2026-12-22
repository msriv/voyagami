import tokens from "../../../../design/tokens.json";

/**
 * The design's colours, plus names for what a colour is for. In light they are design colours; in dark
 * they part ways, so a card is `surface` and never `white`.
 */
const light = {
  ...tokens.color,
  /** Cards, fields and rows. */
  surface: tokens.color.white,
  /** A dark fill that carries white text, in both looks. Also the text on vermilion. */
  night: tokens.color.ink,
  /** Indigo as text, an icon or a border. `indigo` is the fill under white text. */
  link: tokens.color.indigo,
  /** Gold and matcha on a dark fill. `gold` and `matcha` are fills under ink text. */
  goldBright: tokens.color.gold,
  matchaBright: tokens.color.matcha,
  /** Quiet text on `night`. */
  quiet: tokens.color.chipOff,
};

export const colors = light;
export const radius = tokens.radius;
export const hitArea = tokens.hitArea;

export type ColorName = keyof typeof colors;
export type Palette = Record<ColorName, string>;

export const lightPalette: Palette = light;

/**
 * Dark, from the HomeDark board: its ground, card, text, muted, indigo and link colours. The board
 * only shows Home, so gold, matcha and the lines are the light ones taken down until ink reads on them.
 */
export const darkPalette: Palette = {
  ...light,
  washi: "#0F1013",
  surface: "#1C1E24",
  ink: "#F4F0E6",
  muted: "#A4A9B6",
  line: "#2C2F38",
  chipOff: "#3A3F4B",
  night: "#30343F",
  indigo: "#3A4BA0",
  link: "#A9B4E6",
  vermilion: "#FF745C",
  gold: "#57481A",
  matcha: "#2F4231",
  success: "#2E8B62",
};
