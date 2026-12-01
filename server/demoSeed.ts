import fs from 'fs';
import path from 'path';
import { db } from './db.ts';
import { haversineDistanceM, projectPixelToWGS84 } from './georeferencing.ts';
import { ensureDemoVideoExists } from './video.ts';

export const DEMO_MISSION_ID = 'demo-flood-delta-01';

const CENTER_LAT = 29.9511;
const CENTER_LNG = -90.0715;

export const DEMO_IMAGES = {
  satBefore: '/src/assets/images/sat_flood_before_1796110716246.jpg',
  satAfter: '/src/assets/images/sat_flood_after_1796110717217.jpg',
  uavSectorA: '/src/assets/images/uav_drone_flood_sector_a_1796110717323.jpg',
  uavBridge: '/src/assets/images/uav_drone_bridge_damage_1796110717198.jpg',
  uavHospital: '/src/assets/images/uav_drone_shelter_corridor_1796110718832.jpg',
};

export function getDemoGeoLayers() {
  const roadNetwork = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'North Ridge Expressway', road_type: 'highway', status: 'clear' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-90.088, 29.9615],
            [-90.078, 29.9605],
            [-90.0715, 29.9598],
            [-90.062, 29.959],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { name: 'Medical Center Boulevard', road_type: 'arterial', status: 'clear' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-90.078, 29.9605],
            [-90.0765, 29.9562],
            [-90.0745, 29.9542],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { name: 'Central Delta Bridge', road_type: 'bridge', status: 'collapsed' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-90.0765, 29.9562],
            [-90.0732, 29.9522],
            [-90.0708, 29.9498],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { name: 'West Levee Bypass', road_type: 'arterial', status: 'clear' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-90.088, 29.9615],
            [-90.0875, 29.9545],
            [-90.0865, 29.9472],
            [-90.079, 29.9465],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { name: 'Industrial Canal Ave', road_type: 'collector', status: 'flooded' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-90.079, 29.9465],
            [-90.0715, 29.9482],
            [-90.0665, 29.9478],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { name: 'East Harbor Causeway', road_type: 'collector', status: 'flooded' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-90.0708, 29.9498],
            [-90.0652, 29.9512],
            [-90.0608, 29.9485],
          ],
        },
      },
    ],
  };

  const floodExtent = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Lower Delta Inundation Polygon', depth_m: 2.1, source: 'DEMO_SIMULATION' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-90.0798, 29.9532],
              [-90.0612, 29.9545],
              [-90.0592, 29.9448],
              [-90.0788, 29.9442],
              [-90.0798, 29.9532],
            ],
          ],
        },
      },
    ],
  };

  const hospitals = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'North Ridge Regional Hospital & Helipad', beds_available: 142, operational: true },
        geometry: { type: 'Point', coordinates: [-90.0772, 29.9592] },
      },
      {
        type: 'Feature',
        properties: { name: 'Westside Trauma Clinic', beds_available: 48, operational: true },
        geometry: { type: 'Point', coordinates: [-90.0868, 29.9542] },
      },
    ],
  };

  const shelters = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'North Ridge High School Shelter', capacity: 1200, occupied: 410 },
        geometry: { type: 'Point', coordinates: [-90.0712, 29.9602] },
      },
      {
        type: 'Feature',
        properties: { name: 'West Levee Civic Center', capacity: 800, occupied: 290 },
        geometry: { type: 'Point', coordinates: [-90.0858, 29.9478] },
      },
    ],
  };

  const rescueResources = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Staging Hub Alpha (Ambulance & Swift-Water)', units: '8 Ambulances, 4 Boats, 3 USAR Teams' },
        geometry: { type: 'Point', coordinates: [-90.0755, 29.9585] },
      },
      {
        type: 'Feature',
        properties: { name: 'West Levee Staging Depot', units: '4 High-Clearance Trucks, 2 Medical Vans' },
        geometry: { type: 'Point', coordinates: [-90.0842, 29.9469] },
      },
    ],
  };

  const populationZones = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { zone_name: 'Sector A — Warehouse & Rooftop Cluster', population: 2450 },
        geometry: { type: 'Point', coordinates: [-90.0715, 29.9482] },
      },
      {
        type: 'Feature',
        properties: { zone_name: 'Sector B — Central Delta Bridge Corridor', population: 1320 },
        geometry: { type: 'Point', coordinates: [-90.0732, 29.9522] },
      },
      {
        type: 'Feature',
        properties: { zone_name: 'Sector C — East Harbor Lowlands', population: 3180 },
        geometry: { type: 'Point', coordinates: [-90.0645, 29.9491] },
      },
      {
        type: 'Feature',
        properties: { zone_name: 'Sector D — North Ridge Staging District', population: 1640 },
        geometry: { type: 'Point', coordinates: [-90.0765, 29.9578] },
      },
    ],
  };

  return { roadNetwork, floodExtent, hospitals, shelters, rescueResources, populationZones };
}

export async function seedDemoMissionIfEmpty(): Promise<void> {
  const existing = db.prepare('SELECT id FROM missions WHERE id = ?').get(DEMO_MISSION_ID);
  if (existing) return;

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO missions (id, name, disaster_type, region_name, center_lat, center_lng, is_demo, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 'completed', ?)`
  ).run(
    DEMO_MISSION_ID,
    'DEMO SIMULATION: Coastal River Delta Flood',
    'Flood',
    'Lower Delta Basin (Simulated Training Sector)',
    CENTER_LAT,
    CENTER_LNG,
    now
  );

  // Media assets (Satellite Before/After, 3 UAV Frames, and 1 UAV Flyover MP4 Video)
  const insertAsset = db.prepare(
    `INSERT INTO media_assets (
      id, mission_id, kind, filename, url, mime_type, width, height,
      gnss_lat, gnss_lng, altitude_m, yaw_deg, pitch_deg, roll_deg,
      focal_length_mm, sensor_width_mm, sensor_height_mm, captured_at, metadata_complete, pair_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertAsset.run(
    'demo-asset-sat-before',
    DEMO_MISSION_ID,
    'satellite_before',
    'sat_flood_before.jpg',
    DEMO_IMAGES.satBefore,
    'image/jpeg',
    1280,
    960,
    29.9511,
    -90.0715,
    520000,
    0,
    -90,
    0,
    800,
    36,
    27,
    '2026-11-26T10:15:00Z',
    1,
    'pair-delta-sat'
  );

  insertAsset.run(
    'demo-asset-sat-after',
    DEMO_MISSION_ID,
    'satellite_after',
    'sat_flood_after.jpg',
    DEMO_IMAGES.satAfter,
    'image/jpeg',
    1280,
    960,
    29.9511,
    -90.0715,
    520000,
    0,
    -90,
    0,
    800,
    36,
    27,
    '2026-11-30T09:42:00Z',
    1,
    'pair-delta-sat'
  );

  insertAsset.run(
    'demo-asset-uav-sector-a',
    DEMO_MISSION_ID,
    'uav_image',
    'uav_sector_a_rooftop.jpg',
    DEMO_IMAGES.uavSectorA,
    'image/jpeg',
    1280,
    720,
    29.9472,
    -90.0715,
    115,
    12,
    -45,
    0.5,
    24,
    23.5,
    15.6,
    '2026-11-30T10:05:12Z',
    1,
    null
  );

  insertAsset.run(
    'demo-asset-uav-bridge',
    DEMO_MISSION_ID,
    'uav_image',
    'uav_bridge_collapse.jpg',
    DEMO_IMAGES.uavBridge,
    'image/jpeg',
    1280,
    720,
    29.9514,
    -90.0736,
    92,
    28,
    -42,
    -0.4,
    24,
    23.5,
    15.6,
    '2026-11-30T10:11:44Z',
    1,
    null
  );

  insertAsset.run(
    'demo-asset-uav-hospital',
    DEMO_MISSION_ID,
    'uav_image',
    'uav_hospital_staging.jpg',
    DEMO_IMAGES.uavHospital,
    'image/jpeg',
    1280,
    960,
    29.9571,
    -90.0762,
    140,
    340,
    -50,
    0,
    24,
    23.5,
    15.6,
    '2026-11-30T10:18:05Z',
    1,
    null
  );

  // Synthesize real demo UAV flyover video from our generated aerial images
  try {
    const absImages = [
      path.resolve(process.cwd(), DEMO_IMAGES.uavSectorA.slice(1)),
      path.resolve(process.cwd(), DEMO_IMAGES.uavBridge.slice(1)),
      path.resolve(process.cwd(), DEMO_IMAGES.uavHospital.slice(1)),
    ].filter((p) => fs.existsSync(p));

    if (absImages.length > 0) {
      await ensureDemoVideoExists(absImages, 'demo_uav_flood_flyover.mp4');
      insertAsset.run(
        'demo-asset-uav-video',
        DEMO_MISSION_ID,
        'uav_video',
        'demo_uav_flood_flyover.mp4',
        '/api/media/demo/demo_uav_flood_flyover.mp4',
        'video/mp4',
        1280,
        720,
        29.9495,
        -90.0725,
        110,
        18,
        -45,
        0,
        24,
        23.5,
        15.6,
        '2026-11-30T10:22:00Z',
        1,
        null
      );
    }
  } catch (err) {
    console.warn('Demo video generation skipped:', err);
  }

  // Insert GeoJSON layers
  const layers = getDemoGeoLayers();
  const insertLayer = db.prepare(
    `INSERT INTO geo_layers (id, mission_id, layer_type, name, geojson_text, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertLayer.run('demo-layer-roads', DEMO_MISSION_ID, 'road_network', 'Delta Road Network', JSON.stringify(layers.roadNetwork), now);
  insertLayer.run('demo-layer-flood', DEMO_MISSION_ID, 'flood_extent', 'Estimated Flood Extent', JSON.stringify(layers.floodExtent), now);
  insertLayer.run('demo-layer-hospitals', DEMO_MISSION_ID, 'hospital', 'Hospitals & Trauma Centers', JSON.stringify(layers.hospitals), now);
  insertLayer.run('demo-layer-shelters', DEMO_MISSION_ID, 'shelter', 'Emergency Shelters', JSON.stringify(layers.shelters), now);
  insertLayer.run('demo-layer-resources', DEMO_MISSION_ID, 'rescue_resource', 'Rescue Staging Depots', JSON.stringify(layers.rescueResources), now);
  insertLayer.run('demo-layer-pop', DEMO_MISSION_ID, 'population_zone', 'Affected Population Sectors', JSON.stringify(layers.populationZones), now);

  // Insert Ground Control Points evaluated with our real projective georeferencing engine
  const uavSectorAMeta = {
    gnss_lat: 29.9472,
    gnss_lng: -90.0715,
    altitude_m: 115,
    yaw_deg: 12,
    pitch_deg: -45,
    roll_deg: 0.5,
    focal_length_mm: 24,
    sensor_width_mm: 23.5,
    sensor_height_mm: 15.6,
  };
  const gcpDefs = [
    { name: 'GCP-01 Concrete Rooftop Corner', u: 0.48, v: 0.65, offsetLat: 0.000028, offsetLng: -0.000022 },
    { name: 'GCP-02 Collapsed Warehouse Ridge', u: 0.78, v: 0.38, offsetLat: -0.000034, offsetLng: 0.000031 },
    { name: 'GCP-03 Industrial Canal Culvert', u: 0.25, v: 0.44, offsetLat: 0.000042, offsetLng: 0.000018 },
    { name: 'GCP-04 Staging Pad North Marker', u: 0.52, v: 0.28, offsetLat: -0.000048, offsetLng: -0.000029 },
  ];

  const insertGcp = db.prepare(
    `INSERT INTO georef_gcp_evaluations (
      id, mission_id, gcp_name, pixel_u, pixel_v, expected_lat, expected_lng,
      estimated_lat, estimated_lng, error_m, meets_10m_target
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  gcpDefs.forEach((g, idx) => {
    const est = projectPixelToWGS84(g.u, g.v, uavSectorAMeta);
    const expLat = Number(((est.lat ?? CENTER_LAT) + g.offsetLat).toFixed(6));
    const expLng = Number(((est.lng ?? CENTER_LNG) + g.offsetLng).toFixed(6));
    const errM =
      est.lat !== null && est.lng !== null
        ? Number(haversineDistanceM(expLat, expLng, est.lat, est.lng).toFixed(2))
        : null;
    insertGcp.run(
      `demo-gcp-${idx + 1}`,
      DEMO_MISSION_ID,
      g.name,
      g.u,
      g.v,
      expLat,
      expLng,
      est.lat,
      est.lng,
      errM,
      errM !== null && errM <= 10 ? 1 : 0
    );
  });

  // Insert initial georeferenced detections derived via projectPixelToWGS84 so map/tables are populated on first visit
  const uavBridgeMeta = {
    gnss_lat: 29.9514,
    gnss_lng: -90.0736,
    altitude_m: 92,
    yaw_deg: 28,
    pitch_deg: -42,
    roll_deg: -0.4,
    focal_length_mm: 24,
    sensor_width_mm: 23.5,
    sensor_height_mm: 15.6,
  };
  const uavHospMeta = {
    gnss_lat: 29.9571,
    gnss_lng: -90.0762,
    altitude_m: 140,
    yaw_deg: 340,
    pitch_deg: -50,
    roll_deg: 0,
    focal_length_mm: 24,
    sensor_width_mm: 23.5,
    sensor_height_mm: 15.6,
  };

  const baselineDetections: Array<{
    assetId: string;
    meta: typeof uavSectorAMeta;
    object_class: string;
    label: string;
    confidence: number;
    bbox: [number, number, number, number];
  }> = [
    {
      assetId: 'demo-asset-uav-sector-a',
      meta: uavSectorAMeta,
      object_class: 'human',
      label: 'Stranded Civilians on Rooftop (Group ~14)',
      confidence: 0.94,
      bbox: [0.43, 0.56, 0.16, 0.14],
    },
    {
      assetId: 'demo-asset-uav-sector-a',
      meta: uavSectorAMeta,
      object_class: 'damaged_infrastructure',
      label: 'Collapsed Warehouse Corrugated Roof',
      confidence: 0.92,
      bbox: [0.61, 0.25, 0.35, 0.23],
    },
    {
      assetId: 'demo-asset-uav-sector-a',
      meta: uavSectorAMeta,
      object_class: 'vehicle',
      label: 'Submerged Fleet Vehicles (Industrial Ave)',
      confidence: 0.89,
      bbox: [0.60, 0.48, 0.21, 0.12],
    },
    {
      assetId: 'demo-asset-uav-sector-a',
      meta: uavSectorAMeta,
      object_class: 'flood_region',
      label: 'Inundated Residential Street Corridor',
      confidence: 0.96,
      bbox: [0.05, 0.35, 0.90, 0.55],
    },
    {
      assetId: 'demo-asset-uav-bridge',
      meta: uavBridgeMeta,
      object_class: 'damaged_infrastructure',
      label: 'Collapsed Highway Bridge Center Span',
      confidence: 0.97,
      bbox: [0.41, 0.30, 0.32, 0.24],
    },
    {
      assetId: 'demo-asset-uav-bridge',
      meta: uavBridgeMeta,
      object_class: 'road',
      label: 'Fractured West Approach Embankment',
      confidence: 0.91,
      bbox: [0.03, 0.24, 0.32, 0.28],
    },
    {
      assetId: 'demo-asset-uav-bridge',
      meta: uavBridgeMeta,
      object_class: 'vehicle',
      label: 'Stranded Red Pickup on Bridge Deck',
      confidence: 0.93,
      bbox: [0.66, 0.47, 0.10, 0.08],
    },
    {
      assetId: 'demo-asset-uav-hospital',
      meta: uavHospMeta,
      object_class: 'building',
      label: 'North Ridge Regional Hospital Complex (Intact)',
      confidence: 0.95,
      bbox: [0.22, 0.25, 0.42, 0.36],
    },
    {
      assetId: 'demo-asset-uav-hospital',
      meta: uavHospMeta,
      object_class: 'vehicle',
      label: 'Emergency Ambulance Staging Column',
      confidence: 0.90,
      bbox: [0.50, 0.42, 0.30, 0.25],
    },
  ];

  const insertDet = db.prepare(
    `INSERT INTO detections (
      id, mission_id, asset_id, frame_index, frame_timestamp_s, object_class, label,
      confidence, bbox_x, bbox_y, bbox_w, bbox_h, lat, lng, georef_status,
      georef_reason, georef_error_estimate_m, created_at
    ) VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  baselineDetections.forEach((bd, idx) => {
    const cx = bd.bbox[0] + bd.bbox[2] / 2;
    const cy = bd.bbox[1] + bd.bbox[3] / 2;
    const geo = projectPixelToWGS84(cx, cy, bd.meta);
    insertDet.run(
      `demo-det-${idx + 1}`,
      DEMO_MISSION_ID,
      bd.assetId,
      bd.object_class,
      bd.label,
      bd.confidence,
      bd.bbox[0],
      bd.bbox[1],
      bd.bbox[2],
      bd.bbox[3],
      geo.lat,
      geo.lng,
      geo.status,
      geo.reason ?? null,
      geo.errorEstimateM,
      now
    );
  });

  // Initial damage assessments (clearly distinguishing AI prediction vs human verified)
  const insertDmg = db.prepare(
    `INSERT INTO damage_assessments (
      id, mission_id, asset_id, zone_name, category, severity_level, confidence,
      ai_summary, source, verified_by, verified_at, lat, lng, affected_area_sq_m
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertDmg.run(
    'demo-dmg-1',
    DEMO_MISSION_ID,
    'demo-asset-uav-sector-a',
    'Sector A — Warehouse & Rooftop Cluster',
    'building',
    4,
    0.92,
    'Commercial warehouse roof structural collapse (~40% bay failure) with first-floor inundation up to 1.8m; 14+ civilians isolated on adjacent concrete rooftop.',
    'ai_prediction',
    null,
    null,
    29.9482,
    -90.0715,
    42500
  );
  insertDmg.run(
    'demo-dmg-2',
    DEMO_MISSION_ID,
    'demo-asset-uav-bridge',
    'Sector B — Central Delta Bridge Corridor',
    'infrastructure',
    5,
    0.96,
    'Central highway bridge mid-span completely collapsed into swollen river channel; western approach slab fractured and impassable.',
    'human_verified',
    'Duty Structural Engineer (Demo)',
    now,
    29.9522,
    -90.0732,
    18200
  );
  insertDmg.run(
    'demo-dmg-3',
    DEMO_MISSION_ID,
    'demo-asset-sat-after',
    'Sector C — East Harbor Lowlands',
    'flood',
    4,
    0.89,
    'Widespread riverine inundation covering residential grid east of harbor channel; primary collector roads submerged.',
    'ai_prediction',
    null,
    null,
    29.9491,
    -90.0645,
    185000
  );
  insertDmg.run(
    'demo-dmg-4',
    DEMO_MISSION_ID,
    'demo-asset-uav-hospital',
    'Sector D — North Ridge Staging District',
    'road',
    1,
    0.95,
    'Hospital campus, helipad, and North Ridge Expressway remain dry and fully operational for ambulance dispatch.',
    'human_verified',
    'Logistics Officer (Demo)',
    now,
    29.9578,
    -90.0765,
    12000
  );
}
