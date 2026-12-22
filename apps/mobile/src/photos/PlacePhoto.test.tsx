import { fireEvent, render, screen } from "@testing-library/react-native";

import { ThemeProvider } from "@/theme";

import { PlacePhoto } from "./PlacePhoto";
import { type Photo, photoFor } from "./useCityPhotos";

const photo = (name: string): Photo => ({
  url: `https://api.example/${name}-960.jpg`,
  smallUrl: `https://api.example/${name}-330.jpg`,
  attribution: "Ann, CC BY 4.0",
  source: "https://commons.example",
  licence: "CC BY 4.0",
});
const card = (name: string, countryCode: string, pic: Photo | null) =>
  ({ name, countryCode, photo: pic }) as Parameters<typeof photoFor>[0][number];

describe("photoFor", () => {
  const hanoi = photo("hanoi");
  const cards = [card("Hue", "VN", null), card("Hanoi", "VN", hanoi)];

  it("matches the city, whatever the case, in the right country", () => {
    expect(photoFor(cards, [{ name: "hanoi ", countryCode: "VN" }])).toBe(hanoi);
    expect(photoFor(cards, [{ name: "Hanoi", countryCode: "US" }])).toBeNull();
  });

  it("goes on to the next place when the first has no photo", () => {
    const places = [
      { name: "Hue", countryCode: "VN" },
      { name: "Hanoi", countryCode: "VN" },
    ];
    expect(photoFor(cards, places)).toBe(hanoi);
  });

  it("takes a city with a photo for a whole country", () => {
    expect(photoFor(cards, [{ name: "Vietnam", countryCode: "VN" }])).toBe(hanoi);
  });
});

describe("PlacePhoto", () => {
  it("shows the credit on request and drops it with the photo when that cannot load", async () => {
    await render(<PlacePhoto photo={photo("hanoi")} height={120} small />, {
      wrapper: ThemeProvider,
    });
    const credit = screen.getByRole("button", { name: "Photo: Ann, CC BY 4.0" });
    await fireEvent.press(credit);
    expect(screen.getByText("Photo credit")).toBeTruthy();
    expect(screen.getByText("Ann, CC BY 4.0")).toBeTruthy();
    // The sheet has two ways to close, the cross and the backdrop.
    const [backdrop] = screen.getAllByRole("button", { name: "Close photo credits" });
    if (!backdrop) throw new Error("no way to close");
    await fireEvent.press(backdrop);
    expect(screen.queryByText("Ann, CC BY 4.0")).toBeNull();

    const [image] = screen.container.queryAll((n) => n.type === "Image");
    if (!image) throw new Error("no picture");
    expect(image.props.source).toEqual({ uri: "https://api.example/hanoi-330.jpg" });
    await fireEvent(image, "error");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
