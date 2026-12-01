import { haversineDistanceM } from './georeferencing.ts';
import type { GeoLayer } from '../src/types.ts';

interface Point {
  lat: number;
  lng: number;
}

interface RoadEdge {
  to: string;
  weightM: number;
  roadName: string;
  blocked: boolean;
}

export interface AccessibilityAnalysis {
  zone_name: string;
  lat: number;
  lng: number;
  nearest_hospital_name: string;
  nearest_hospital_km: number;
  road_accessibility: 'ACCESSIBLE' | 'PARTIALLY_BLOCKED' | 'SEVERELY_RESTRICTED' | 'ISOLATED';
  recommended_route: string;
  blocked_segments: string[];
}

function pointInPolygon(pt: Point, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][1]; // lat
    const yi = ring[i][0]; // lng
    const xj = ring[j][1];
    const yj = ring[j][0];
    const intersect =
      yi > pt.lng !== yj > pt.lng &&
      pt.lat < ((xj - xi) * (pt.lng - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function parseGeoJSONSafe(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return { type: 'FeatureCollection', features: [] };
  }
}

export function analyzeZoneAccessibility(
  zones: Array<{ zone_name: string; lat: number; lng: number }>,
  layers: GeoLayer[],
  damagedPoints: Array<{ lat: number | null; lng: number | null; category: string; severity_level: number }>
): AccessibilityAnalysis[] {
  const roadLayers = layers.filter((l) => l.layer_type === 'road_network');
  const hospitalLayers = layers.filter((l) => l.layer_type === 'hospital');
  const floodLayers = layers.filter((l) => l.layer_type === 'flood_extent');

  const floodPolygons: number[][][] = [];
  for (const fl of floodLayers) {
    const fc = parseGeoJSONSafe(fl.geojson_text);
    for (const f of fc.features ?? []) {
      if (f.geometry?.type === 'Polygon' && f.geometry.coordinates?.[0]) {
        floodPolygons.push(f.geometry.coordinates[0]);
      } else if (f.geometry?.type === 'MultiPolygon') {
        for (const poly of f.geometry.coordinates ?? []) {
          if (poly[0]) floodPolygons.push(poly[0]);
        }
      }
    }
  }

  const hospitals: Array<{ name: string; lat: number; lng: number }> = [];
  for (const hl of hospitalLayers) {
    const fc = parseGeoJSONSafe(hl.geojson_text);
    for (const f of fc.features ?? []) {
      if (f.geometry?.type === 'Point') {
        hospitals.push({
          name: f.properties?.name || 'Regional Hospital',
          lng: f.geometry.coordinates[0],
          lat: f.geometry.coordinates[1],
        });
      }
    }
  }

  // Build road network adjacency graph
  const nodes = new Map<string, Point>();
  const graph = new Map<string, RoadEdge[]>();
  const blockedRoadNames = new Set<string>();

  const nodeKey = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

  for (const rl of roadLayers) {
    const fc = parseGeoJSONSafe(rl.geojson_text);
    for (const f of fc.features ?? []) {
      if (f.geometry?.type !== 'LineString') continue;
      const coords: number[][] = f.geometry.coordinates ?? [];
      const roadName = f.properties?.name || 'Unnamed Road';
      const propStatus = String(f.properties?.status || '').toLowerCase();

      for (let i = 0; i < coords.length - 1; i++) {
        const [lng1, lat1] = coords[i];
        const [lng2, lat2] = coords[i + 1];
        const k1 = nodeKey(lat1, lng1);
        const k2 = nodeKey(lat2, lng2);
        nodes.set(k1, { lat: lat1, lng: lng1 });
        nodes.set(k2, { lat: lat2, lng: lng2 });

        const mid: Point = { lat: (lat1 + lat2) / 2, lng: (lng1 + lng2) / 2 };
        const inFlood = floodPolygons.some((poly) => pointInPolygon(mid, poly));
        const nearDamage = damagedPoints.some(
          (dp) =>
            dp.lat !== null &&
            dp.lng !== null &&
            dp.severity_level >= 4 &&
            (dp.category === 'road' || dp.category === 'infrastructure') &&
            haversineDistanceM(mid.lat, mid.lng, dp.lat, dp.lng) < 120
        );

        const blocked =
          propStatus === 'blocked' ||
          propStatus === 'collapsed' ||
          propStatus === 'flooded' ||
          inFlood ||
          nearDamage;

        if (blocked) blockedRoadNames.add(roadName);

        const dist = haversineDistanceM(lat1, lng1, lat2, lng2);
        if (!graph.has(k1)) graph.set(k1, []);
        if (!graph.has(k2)) graph.set(k2, []);
        graph.get(k1)!.push({ to: k2, weightM: dist, roadName, blocked });
        graph.get(k2)!.push({ to: k1, weightM: dist, roadName, blocked });
      }
    }
  }

  const findNearestNode = (lat: number, lng: number): string | null => {
    let best: string | null = null;
    let bestD = Infinity;
    for (const [k, pt] of nodes.entries()) {
      const d = haversineDistanceM(lat, lng, pt.lat, pt.lng);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  };

  const dijkstra = (startKey: string, endKey: string, allowBlocked: boolean) => {
    const dist = new Map<string, number>();
    const prev = new Map<string, { from: string; roadName: string; blocked: boolean }>();
    const visited = new Set<string>();
    dist.set(startKey, 0);

    const queue: string[] = [startKey];
    while (queue.length > 0) {
      queue.sort((a, b) => (dist.get(a) ?? Infinity) - (dist.get(b) ?? Infinity));
      const curr = queue.shift()!;
      if (curr === endKey) break;
      if (visited.has(curr)) continue;
      visited.add(curr);

      const currD = dist.get(curr) ?? Infinity;
      for (const edge of graph.get(curr) ?? []) {
        if (!allowBlocked && edge.blocked) continue;
        const penalty = edge.blocked ? edge.weightM * 10 : edge.weightM;
        const alt = currD + penalty;
        if (alt < (dist.get(edge.to) ?? Infinity)) {
          dist.set(edge.to, alt);
          prev.set(edge.to, { from: curr, roadName: edge.roadName, blocked: edge.blocked });
          queue.push(edge.to);
        }
      }
    }

    if (!dist.has(endKey)) return null;
    const roadNames: string[] = [];
    const blockedSegs: string[] = [];
    let step = endKey;
    while (step !== startKey) {
      const p = prev.get(step);
      if (!p) break;
      if (!roadNames.includes(p.roadName)) roadNames.unshift(p.roadName);
      if (p.blocked && !blockedSegs.includes(p.roadName)) blockedSegs.push(p.roadName);
      step = p.from;
    }
    return { distanceM: dist.get(endKey)!, roadNames, blockedSegs };
  };

  return zones.map((zone) => {
    // Find nearest hospital by Euclidean/Haversine baseline
    let nearestHospital = hospitals[0] ?? {
      name: 'No Hospital Layer Loaded',
      lat: zone.lat,
      lng: zone.lng,
    };
    let straightDistM = Infinity;
    for (const h of hospitals) {
      const d = haversineDistanceM(zone.lat, zone.lng, h.lat, h.lng);
      if (d < straightDistM) {
        straightDistM = d;
        nearestHospital = h;
      }
    }

    if (hospitals.length === 0 || nodes.size === 0) {
      return {
        zone_name: zone.zone_name,
        lat: zone.lat,
        lng: zone.lng,
        nearest_hospital_name: nearestHospital.name,
        nearest_hospital_km: hospitals.length ? Number((straightDistM / 1000).toFixed(2)) : 0,
        road_accessibility: 'PARTIALLY_BLOCKED',
        recommended_route: 'Road network or hospital GIS layer pending — using straight-line telemetry.',
        blocked_segments: Array.from(blockedRoadNames),
      };
    }

    const startNode = findNearestNode(nearestHospital.lat, nearestHospital.lng);
    const endNode = findNearestNode(zone.lat, zone.lng);

    if (!startNode || !endNode) {
      return {
        zone_name: zone.zone_name,
        lat: zone.lat,
        lng: zone.lng,
        nearest_hospital_name: nearestHospital.name,
        nearest_hospital_km: Number((straightDistM / 1000).toFixed(2)),
        road_accessibility: 'ISOLATED',
        recommended_route: 'No connected road nodes near target zone — deploy rescue boat or helicopter.',
        blocked_segments: Array.from(blockedRoadNames),
      };
    }

    const clearRoute = dijkstra(startNode, endNode, false);
    const zoneInFlood = floodPolygons.some((poly) =>
      pointInPolygon({ lat: zone.lat, lng: zone.lng }, poly)
    );

    if (clearRoute && !zoneInFlood) {
      const totalRouteM = Math.max(straightDistM, clearRoute.distanceM);
      const routeKm = Number((totalRouteM / 1000).toFixed(2));
      const detourRatio = straightDistM > 350 ? clearRoute.distanceM / straightDistM : 1;
      const accessibility = detourRatio > 1.75 ? 'PARTIALLY_BLOCKED' : 'ACCESSIBLE';
      return {
        zone_name: zone.zone_name,
        lat: zone.lat,
        lng: zone.lng,
        nearest_hospital_name: nearestHospital.name,
        nearest_hospital_km: routeKm,
        road_accessibility: accessibility,
        recommended_route: `Clear corridor via ${clearRoute.roadNames.join(' -> ')} (${routeKm} km)`,
        blocked_segments: Array.from(blockedRoadNames),
      };
    }

    if (clearRoute && zoneInFlood) {
      const routeKm = Number((clearRoute.distanceM / 1000).toFixed(2));
      return {
        zone_name: zone.zone_name,
        lat: zone.lat,
        lng: zone.lng,
        nearest_hospital_name: nearestHospital.name,
        nearest_hospital_km: routeKm,
        road_accessibility: 'SEVERELY_RESTRICTED',
        recommended_route: `Ground staging via ${clearRoute.roadNames.join(' -> ')}, final approach flooded — high-clearance / amphibious boat required.`,
        blocked_segments: Array.from(blockedRoadNames),
      };
    }

    // No unblocked route exists -> check fallback blocked path
    const blockedRoute = dijkstra(startNode, endNode, true);
    return {
      zone_name: zone.zone_name,
      lat: zone.lat,
      lng: zone.lng,
      nearest_hospital_name: nearestHospital.name,
      nearest_hospital_km: Number((straightDistM / 1000).toFixed(2)),
      road_accessibility: 'ISOLATED',
      recommended_route: blockedRoute
        ? `Primary road access severed (${blockedRoute.blockedSegs.join(', ')}). Airlift or shallow-draft rescue boat dispatch from ${nearestHospital.name} required.`
        : `Zone isolated from road network. Airlift / waterborne evacuation required.`,
      blocked_segments: blockedRoute ? blockedRoute.blockedSegs : Array.from(blockedRoadNames),
    };
  });
}
