import { describe, it, expect } from "vitest";
import { nearestOnPolyline, cleanAlertMessage, formatDistance } from "../src/utils/routeGap";

describe("route gap", () => {
  const route = [[12.0, 76.0], [12.0, 77.0]]; // due east
  it("finds the perpendicular foot point and distance", () => {
    const r = nearestOnPolyline([12.01, 76.5], route);
    expect(r.point[1]).toBeCloseTo(76.5, 3);
    expect(r.distanceM).toBeGreaterThan(1050);
    expect(r.distanceM).toBeLessThan(1150);
  });
  it("clamps to the route end when past it", () => {
    expect(nearestOnPolyline([12.0, 77.5], route).point[1]).toBeCloseTo(77.0, 5);
  });
  it("returns null without a usable polyline", () => {
    expect(nearestOnPolyline([12, 76], [])).toBeNull();
  });
  it("hides the useless progress suffix", () => {
    expect(cleanAlertMessage("Traveller is 7.0 km off planned route towards Ballari. (Progress: 0%).")).toBe("Traveller is 7.0 km off planned route towards Ballari.");
  });
  it("formats distances", () => {
    expect(formatDistance(850)).toBe("850 m");
    expect(formatDistance(7040)).toBe("7.0 km");
  });
});
