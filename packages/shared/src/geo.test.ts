import { describe, expect, it } from "vitest";
import { parseLocation } from "./geo";

describe("parseLocation", () => {
  const here = { lat: -41.2686, lng: 174.9512 };
  it("reads coordinates and Google Maps links", () => {
    expect(parseLocation("-41.2686, 174.9512")).toEqual(here);
    expect(parseLocation("https://www.google.com/maps?q=-41.2686,174.9512")).toEqual(here);
    expect(parseLocation("https://www.google.com/maps/@-41.2686,174.9512,17z")).toEqual(here);
    // the pin wins over the map centre
    expect(
      parseLocation("https://www.google.com/maps/place/X/@-41.3,174.9,17z/data=!3d-41.2686!4d174.9512"),
    ).toEqual(here);
  });
  it("rejects short links, other text and places outside New Zealand", () => {
    expect(parseLocation("https://maps.app.goo.gl/abc123")).toBeNull();
    expect(parseLocation("151 Coast Rd")).toBeNull();
    expect(parseLocation("174.9512, -41.2686")).toBeNull();
  });
});
