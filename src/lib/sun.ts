// Sun position for a time and place (NOAA's simplified solar equations, good to about a degree).
// Used to light the flyover at the time the GPX was actually recorded.

const RAD = Math.PI / 180;

export interface SunPosition {
  /** Degrees above the horizon; negative at night. */
  elevation: number;
  /** Compass degrees, 0 = north, 90 = east. */
  azimuth: number;
}

export function sunPosition(epochMs: number, lat: number, lng: number): SunPosition {
  const date = new Date(epochMs);
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((epochMs - start) / 86_400_000);
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hours - 12) / 24);

  const eqTime =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);

  const trueSolarMin = hours * 60 + eqTime + 4 * lng;
  const hourAngle = (trueSolarMin / 4 - 180) * RAD;
  const phi = lat * RAD;

  const cosZenith = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)));
  const az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi));
  return { elevation: 90 - zenith / RAD, azimuth: (az / RAD + 180 + 360) % 360 };
}
