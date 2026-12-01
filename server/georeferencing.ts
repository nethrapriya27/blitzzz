import type { CameraMetadata, DetectionRecord } from '../src/types.ts';

const EARTH_RADIUS_M = 6378137.0;

export interface GeorefResult {
  lat: number | null;
  lng: number | null;
  status: 'georeferenced' | 'insufficient_metadata';
  reason?: string;
  errorEstimateM: number | null;
  groundSampleDistanceM: number | null;
}

export function isMetadataComplete(meta: CameraMetadata): { valid: boolean; missing: string[] } {
  const missing: string[] = [];
  if (meta.gnss_lat === null || meta.gnss_lat === undefined || Number.isNaN(meta.gnss_lat)) missing.push('gnss_lat');
  if (meta.gnss_lng === null || meta.gnss_lng === undefined || Number.isNaN(meta.gnss_lng)) missing.push('gnss_lng');
  if (meta.altitude_m === null || meta.altitude_m === undefined || meta.altitude_m <= 0) missing.push('altitude_m');
  if (meta.yaw_deg === null || meta.yaw_deg === undefined || Number.isNaN(meta.yaw_deg)) missing.push('yaw_deg');
  if (meta.pitch_deg === null || meta.pitch_deg === undefined || Number.isNaN(meta.pitch_deg)) missing.push('pitch_deg');
  if (meta.roll_deg === null || meta.roll_deg === undefined || Number.isNaN(meta.roll_deg)) missing.push('roll_deg');
  if (meta.focal_length_mm === null || meta.focal_length_mm === undefined || meta.focal_length_mm <= 0) missing.push('focal_length_mm');
  if (meta.sensor_width_mm === null || meta.sensor_width_mm === undefined || meta.sensor_width_mm <= 0) missing.push('sensor_width_mm');
  if (meta.sensor_height_mm === null || meta.sensor_height_mm === undefined || meta.sensor_height_mm <= 0) missing.push('sensor_height_mm');
  return { valid: missing.length === 0, missing };
}

/**
 * Projects normalized image coordinates (u, v in [0, 1], top-left origin)
 * onto the local ground plane (z = 0) using a calibrated pinhole camera model
 * and Euler camera orientation:
 *   - yaw_deg: clockwise from True North (0 = North, 90 = East)
 *   - pitch_deg: depression angle from horizon (-90 = straight down nadir, -45 = 45deg oblique down)
 *   - roll_deg: wing bank angle
 */
export function projectPixelToWGS84(
  u: number,
  v: number,
  meta: CameraMetadata
): GeorefResult {
  const check = isMetadataComplete(meta);
  if (!check.valid) {
    return {
      lat: null,
      lng: null,
      status: 'insufficient_metadata',
      reason: `Missing required camera/GNSS metadata: ${check.missing.join(', ')}`,
      errorEstimateM: null,
      groundSampleDistanceM: null,
    };
  }

  const lat0 = meta.gnss_lat!;
  const lng0 = meta.gnss_lng!;
  const alt = meta.altitude_m!;
  const f = meta.focal_length_mm!;
  const sw = meta.sensor_width_mm!;
  const sh = meta.sensor_height_mm!;

  // Camera frame ray: +X right, +Y down in image plane, +Z forward along optical axis
  const xCam = (u - 0.5) * sw;
  const yCam = (v - 0.5) * sh;
  const zCam = f;

  // Normalize ray in camera coordinates
  const len = Math.hypot(xCam, yCam, zCam);
  const rx = xCam / len;
  const ry = yCam / len;
  const rz = zCam / len;

  // Apply roll around camera optical axis (+Z)
  const rollRad = (meta.roll_deg! * Math.PI) / 180;
  const xRoll = rx * Math.cos(rollRad) - ry * Math.sin(rollRad);
  const yRoll = rx * Math.sin(rollRad) + ry * Math.cos(rollRad);
  const zRoll = rz;

  // Convert pitch: -90 is straight down (nadir), 0 is horizontal
  // In local North-East-Down (NED) frame before yaw:
  // If pitch = 0 (horizontal forward along North): zCam -> North, -yCam -> Up (so +yCam -> Down)
  // Depression angle theta = -pitch_deg (so nadir = +90 deg down from North)
  const depRad = (-meta.pitch_deg! * Math.PI) / 180;
  const northBeforeYaw = zRoll * Math.cos(depRad) - yRoll * Math.sin(depRad);
  const eastBeforeYaw = xRoll;
  const downComponent = zRoll * Math.sin(depRad) + yRoll * Math.cos(depRad);

  // If ray does not intersect ground plane below UAV
  if (downComponent <= 0.02) {
    return {
      lat: null,
      lng: null,
      status: 'insufficient_metadata',
      reason: 'Camera ray points at or above horizon; no ground plane intersection.',
      errorEstimateM: null,
      groundSampleDistanceM: null,
    };
  }

  const t = alt / downComponent;
  const dNorthPre = northBeforeYaw * t;
  const dEastPre = eastBeforeYaw * t;

  // Rotate by yaw clockwise from North
  const yawRad = (meta.yaw_deg! * Math.PI) / 180;
  const dNorth = dNorthPre * Math.cos(yawRad) - dEastPre * Math.sin(yawRad);
  const dEast = dNorthPre * Math.sin(yawRad) + dEastPre * Math.cos(yawRad);

  // Convert local ENU offsets (meters) to WGS84 delta lat/lng
  const latRad = (lat0 * Math.PI) / 180;
  const dLat = (dNorth / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLng = (dEast / (EARTH_RADIUS_M * Math.cos(latRad))) * (180 / Math.PI);

  // Estimate positional uncertainty (GNSS RTK/SBAS + IMU attitude propagation)
  const slantRange = Math.hypot(dNorth, dEast, alt);
  const imuErrorRad = (0.8 * Math.PI) / 180; // ~0.8 deg attitude uncertainty
  const gnssErrorM = alt > 1000 ? 3.5 : 1.8; // Satellite vs UAV GNSS baseline
  const attitudeErrorM = slantRange * Math.tan(imuErrorRad);
  const errorEstimateM = Number(Math.hypot(gnssErrorM, attitudeErrorM).toFixed(2));
  const gsdM = Number(((alt * sw) / (f * 1920)).toFixed(3));

  return {
    lat: Number((lat0 + dLat).toFixed(6)),
    lng: Number((lng0 + dLng).toFixed(6)),
    status: 'georeferenced',
    errorEstimateM,
    groundSampleDistanceM: gsdM,
  };
}

export function haversineDistanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

export function detectionsToGeoJSON(detections: DetectionRecord[]) {
  const valid = detections.filter(
    (d) => d.georef_status === 'georeferenced' && d.lat !== null && d.lng !== null
  );

  return {
    type: 'FeatureCollection',
    metadata: {
      total_detections: detections.length,
      georeferenced_features: valid.length,
      unreferenced_skipped: detections.length - valid.length,
      crs: 'urn:ogc:def:crs:OGC:1.3:CRS84',
      generated_at: new Date().toISOString(),
    },
    features: valid.map((d) => ({
      type: 'Feature',
      id: d.id,
      geometry: {
        type: 'Point',
        coordinates: [d.lng, d.lat],
      },
      properties: {
        object_class: d.object_class,
        label: d.label,
        confidence: d.confidence,
        bbox: [d.bbox_x, d.bbox_y, d.bbox_w, d.bbox_h],
        frame_index: d.frame_index,
        frame_timestamp_s: d.frame_timestamp_s,
        georef_error_estimate_m: d.georef_error_estimate_m,
        timestamp: d.created_at,
      },
    })),
  };
}

export function detectionsToCSV(detections: DetectionRecord[]): string {
  const headers = [
    'id',
    'asset_id',
    'object_class',
    'label',
    'confidence',
    'bbox_x',
    'bbox_y',
    'bbox_w',
    'bbox_h',
    'latitude',
    'longitude',
    'georef_status',
    'georef_error_estimate_m',
    'timestamp',
  ];

  const escapeCsv = (val: unknown) => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = detections.map((d) =>
    [
      d.id,
      d.asset_id,
      d.object_class,
      d.label,
      d.confidence.toFixed(4),
      d.bbox_x.toFixed(4),
      d.bbox_y.toFixed(4),
      d.bbox_w.toFixed(4),
      d.bbox_h.toFixed(4),
      d.lat ?? '',
      d.lng ?? '',
      d.georef_status,
      d.georef_error_estimate_m ?? '',
      d.created_at,
    ]
      .map(escapeCsv)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
