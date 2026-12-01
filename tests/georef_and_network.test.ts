import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectionsToCSV,
  detectionsToGeoJSON,
  haversineDistanceM,
  projectPixelToWGS84,
} from '../server/georeferencing.ts';
import { analyzeZoneAccessibility } from '../server/geospatial.ts';
import { getDemoGeoLayers } from '../server/demoSeed.ts';
import type { DetectionRecord, GeoLayer } from '../src/types.ts';

test('georeferencing projects nadir center pixel directly to UAV GNSS position', () => {
  const res = projectPixelToWGS84(0.5, 0.5, {
    gnss_lat: 29.9511,
    gnss_lng: -90.0715,
    altitude_m: 120,
    yaw_deg: 0,
    pitch_deg: -90,
    roll_deg: 0,
    focal_length_mm: 24,
    sensor_width_mm: 23.5,
    sensor_height_mm: 15.6,
  });

  assert.equal(res.status, 'georeferenced');
  assert.ok(res.lat !== null && res.lng !== null);
  const err = haversineDistanceM(29.9511, -90.0715, res.lat!, res.lng!);
  assert.ok(err < 1.0, `Expected <1m error at nadir center, got ${err}`);
});

test('georeferencing refuses to fabricate coordinates when metadata is incomplete', () => {
  const res = projectPixelToWGS84(0.5, 0.5, {
    gnss_lat: 29.9511,
    gnss_lng: null,
    altitude_m: 120,
    yaw_deg: 0,
    pitch_deg: -45,
    roll_deg: 0,
    focal_length_mm: 24,
    sensor_width_mm: 23.5,
    sensor_height_mm: 15.6,
  });

  assert.equal(res.status, 'insufficient_metadata');
  assert.equal(res.lat, null);
  assert.equal(res.lng, null);
});

test('geospatial Dijkstra router identifies isolated flooded zones vs accessible ridge district', () => {
  const demo = getDemoGeoLayers();
  const layers: GeoLayer[] = [
    { id: '1', mission_id: 'm1', layer_type: 'road_network', name: 'Roads', geojson_text: JSON.stringify(demo.roadNetwork), created_at: '' },
    { id: '2', mission_id: 'm1', layer_type: 'hospital', name: 'Hospitals', geojson_text: JSON.stringify(demo.hospitals), created_at: '' },
    { id: '3', mission_id: 'm1', layer_type: 'flood_extent', name: 'Flood', geojson_text: JSON.stringify(demo.floodExtent), created_at: '' },
  ];

  const results = analyzeZoneAccessibility(
    [
      { zone_name: 'Sector D — North Ridge', lat: 29.9578, lng: -90.0765 },
      { zone_name: 'Sector C — East Harbor', lat: 29.9491, lng: -90.0645 },
    ],
    layers,
    [{ lat: 29.9522, lng: -90.0732, category: 'infrastructure', severity_level: 5 }]
  );

  assert.equal(results[0].road_accessibility, 'ACCESSIBLE');
  assert.equal(results[1].road_accessibility, 'ISOLATED');
});

test('GeoJSON and CSV exports filter unreferenced records from GeoJSON while preserving valid WGS84 features', () => {
  const sample: DetectionRecord[] = [
    {
      id: 'd1',
      mission_id: 'm1',
      asset_id: 'a1',
      frame_index: 0,
      frame_timestamp_s: 0,
      object_class: 'human',
      label: 'Rooftop civilian',
      confidence: 0.92,
      bbox_x: 0.4,
      bbox_y: 0.4,
      bbox_w: 0.1,
      bbox_h: 0.1,
      lat: 29.9482,
      lng: -90.0715,
      georef_status: 'georeferenced',
      georef_error_estimate_m: 3.1,
      created_at: '2026-11-30T10:00:00Z',
    },
    {
      id: 'd2',
      mission_id: 'm1',
      asset_id: 'a2',
      frame_index: 0,
      frame_timestamp_s: 0,
      object_class: 'vehicle',
      label: 'Unreferenced vehicle',
      confidence: 0.81,
      bbox_x: 0.2,
      bbox_y: 0.2,
      bbox_w: 0.1,
      bbox_h: 0.1,
      lat: null,
      lng: null,
      georef_status: 'insufficient_metadata',
      georef_error_estimate_m: null,
      created_at: '2026-11-30T10:00:00Z',
    },
  ];

  const fc = detectionsToGeoJSON(sample);
  assert.equal(fc.features.length, 1);
  assert.equal(fc.metadata.unreferenced_skipped, 1);

  const csv = detectionsToCSV(sample);
  assert.ok(csv.includes('Rooftop civilian'));
  assert.ok(csv.includes('insufficient_metadata'));
});
