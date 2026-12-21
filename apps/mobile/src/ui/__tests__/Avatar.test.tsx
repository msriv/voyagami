import { render } from "@testing-library/react-native";
import { Avatar as Drawing, Style } from "@dicebear/core/lite";
import bears from "@dicebear/styles/bears.json";

import { ThemeProvider } from "@/theme";

import { Avatar } from "../Avatar";

const picture = async (seed: string | undefined) =>
  JSON.stringify((await render(<Avatar seed={seed} />, { wrapper: ThemeProvider })).toJSON());

describe("Avatar", () => {
  it("draws the same bear for the same person, another for someone else, and one without a seed", async () => {
    const one = await picture("a1b2c3");
    expect(one).toContain("RNSVGPath");
    expect(await picture("a1b2c3")).toBe(one);
    expect(await picture("d4e5f6")).not.toBe(one);
    expect(await picture(undefined)).toContain("RNSVGPath");
  });

  // An update of DiceBear that changes the drawings gives everyone a new face. Do that on purpose.
  it("keeps the face people already have", () => {
    const svg = new Drawing(new Style(bears), { seed: "a1b2c3", tags: ["!mood:negative"] });
    const parts = [...svg.toString().matchAll(/<g id="([a-z]+-[a-zA-Z]+)/g)].map((m) => m[1]);
    expect(parts.join(" ")).toMatchInlineSnapshot(
      `"clothing-duffle ears-small tuft-swoop muzzle-tall brows-raised eyes-oval nose-oval mouth-smile glasses-round head-round"`,
    );
  });
});
