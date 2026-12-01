import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Layers, MapPin } from 'lucide-react';
import type { MissionStateBundle } from '../api';
import { AccessibilityText, PriorityIndicator, SeverityIndicator } from '../components/SeverityText';

interface Props {
  state: MissionStateBundle;
}

interface SelectedFeature {
  title: string;
  category: string;
  lat: number;
  lng: number;
  details: Record<string, string | number>;
}

const LAYER_TOGGLES = [
  { key: 'humans', label: 'Detected Humans', color: '#EF4444' },
  { key: 'vehicles', label: 'Vehicles', color: '#F59E0B' },
  { key: 'buildings', label: 'Buildings', color: '#38BDF8' },
  { key: 'damaged_infra', label: 'Damaged Infra', color: '#F97316' },
  { key: 'flood', label: 'Flood Regions', color: '#06B6D4' },
  { key: 'roads', label: 'Road Network', color: '#10B981' },
  { key: 'hospitals', label: 'Hospitals', color: '#EC4899' },
  { key: 'shelters', label: 'Shelters', color: '#A855F7' },
  { key: 'rescue', label: 'Rescue Hubs', color: '#22D3EE' },
  { key: 'risk', label: 'High-Risk Zones', color: '#DC2626' },
] as const;

type LayerKey = (typeof LAYER_TOGGLES)[number]['key'];

function makeDivIcon(symbol: string, bg: string, border: string) {
  return L.divIcon({
    className: 'vanguard-custom-marker',
    html: `<div style="width:26px;height:26px;border-radius:6px;background:${bg};border:1.5px solid ${border};color:#f8fafc;display:flex;align-items:center;justify-content:center;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.65);">${symbol}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

export default function DisasterIntelligenceMap({ state }: Props) {
  const { mission, detections, damages, layers, resourcePlans } = state;
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [visible, setVisible] = useState<Record<LayerKey, boolean>>({
    humans: true,
    vehicles: true,
    buildings: true,
    damaged_infra: true,
    flood: true,
    roads: true,
    hospitals: true,
    shelters: true,
    rescue: true,
    risk: true,
  });

  const [selected, setSelected] = useState<SelectedFeature | null>(null);

  const georefDetections = useMemo(
    () => detections.filter((d) => d.georef_status === 'georeferenced' && d.lat !== null && d.lng !== null),
    [detections]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [mission.center_lat, mission.center_lng],
      zoom: 14,
      zoomControl: true,
    });

    // Dark CartoDB basemap + OpenStreetMap fallback
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-center if mission changes
  useEffect(() => {
    if (mapRef.current) {
      mapRef.current.setView([mission.center_lat, mission.center_lng], 14);
    }
  }, [mission.id, mission.center_lat, mission.center_lng]);

  // Render GIS layers and georeferenced detections
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // 1. GeoJSON GIS Layers (Flood extent, Roads, Hospitals, Shelters, Rescue Hubs)
    for (const layer of layers) {
      let fc: any = null;
      try {
        fc = JSON.parse(layer.geojson_text);
      } catch {
        continue;
      }
      if (!fc?.features) continue;

      if (layer.layer_type === 'flood_extent' && visible.flood) {
        L.geoJSON(fc, {
          style: {
            color: '#06B6D4',
            weight: 2,
            fillColor: '#0891B2',
            fillOpacity: 0.24,
            dashArray: '4 4',
          },
          onEachFeature: (f, l) => {
            l.on('click', () => {
              setSelected({
                title: f.properties?.name || 'Flood Inundation Zone',
                category: 'Flood Extent Polygon',
                lat: mission.center_lat,
                lng: mission.center_lng,
                details: {
                  EstimatedDepth: `${f.properties?.depth_m ?? '1.8'} m`,
                  Source: f.properties?.source || 'Remote Sensing Layer',
                },
              });
            });
          },
        }).addTo(group);
      }

      if (layer.layer_type === 'road_network' && visible.roads) {
        L.geoJSON(fc, {
          style: (feature) => {
            const st = String(feature?.properties?.status || '').toLowerCase();
            const isBlocked = st === 'collapsed' || st === 'flooded' || st === 'blocked';
            return {
              color: isBlocked ? '#EF4444' : '#10B981',
              weight: isBlocked ? 4 : 3,
              dashArray: isBlocked ? '6 5' : undefined,
              opacity: 0.9,
            };
          },
          onEachFeature: (f, l) => {
            l.on('click', () => {
              const geom = f.geometry as { type: string; coordinates?: number[][] } | undefined;
              const coords =
                geom?.type === 'LineString' && geom.coordinates?.[0]
                  ? geom.coordinates[0]
                  : [mission.center_lng, mission.center_lat];
              setSelected({
                title: f.properties?.name || 'Road Segment',
                category: 'Road Network',
                lat: coords[1],
                lng: coords[0],
                details: {
                  RoadType: f.properties?.road_type || 'Arterial',
                  Status: String(f.properties?.status || 'clear').toUpperCase(),
                },
              });
            });
          },
        }).addTo(group);
      }

      if (layer.layer_type === 'hospital' && visible.hospitals) {
        for (const f of fc.features) {
          if (f.geometry?.type !== 'Point') continue;
          const [lng, lat] = f.geometry.coordinates;
          const marker = L.marker([lat, lng], {
            icon: makeDivIcon('H', '#9D174D', '#F472B6'),
          }).addTo(group);
          marker.on('click', () => {
            setSelected({
              title: f.properties?.name || 'Hospital',
              category: 'Medical Facility',
              lat,
              lng,
              details: {
                BedsAvailable: f.properties?.beds_available ?? 'Available',
                Operational: f.properties?.operational === false ? 'Limited' : 'Operational',
              },
            });
          });
        }
      }

      if (layer.layer_type === 'shelter' && visible.shelters) {
        for (const f of fc.features) {
          if (f.geometry?.type !== 'Point') continue;
          const [lng, lat] = f.geometry.coordinates;
          const marker = L.marker([lat, lng], {
            icon: makeDivIcon('S', '#581C87', '#C084FC'),
          }).addTo(group);
          marker.on('click', () => {
            setSelected({
              title: f.properties?.name || 'Emergency Shelter',
              category: 'Shelter Facility',
              lat,
              lng,
              details: {
                Capacity: f.properties?.capacity ?? 'N/A',
                Occupied: f.properties?.occupied ?? 0,
              },
            });
          });
        }
      }

      if (layer.layer_type === 'rescue_resource' && visible.rescue) {
        for (const f of fc.features) {
          if (f.geometry?.type !== 'Point') continue;
          const [lng, lat] = f.geometry.coordinates;
          const marker = L.marker([lat, lng], {
            icon: makeDivIcon('R', '#0E7490', '#22D3EE'),
          }).addTo(group);
          marker.on('click', () => {
            setSelected({
              title: f.properties?.name || 'Rescue Staging Hub',
              category: 'Rescue Resource Depot',
              lat,
              lng,
              details: {
                UnitsStaged: f.properties?.units || 'Rescue Teams & Vehicles',
              },
            });
          });
        }
      }
    }

    // 2. Georeferenced AI Detections
    for (const det of georefDetections) {
      const cls = det.object_class;
      if (cls === 'human' && !visible.humans) continue;
      if (cls === 'vehicle' && !visible.vehicles) continue;
      if (cls === 'building' && !visible.buildings) continue;
      if (cls === 'damaged_infrastructure' && !visible.damaged_infra) continue;
      if (cls === 'flood_region' && !visible.flood) continue;
      if (cls === 'road' && !visible.roads) continue;

      const styleMap: Record<string, { sym: string; bg: string; border: string }> = {
        human: { sym: 'P', bg: '#991B1B', border: '#EF4444' },
        vehicle: { sym: 'V', bg: '#92400E', border: '#F59E0B' },
        building: { sym: 'B', bg: '#075985', border: '#38BDF8' },
        damaged_infrastructure: { sym: '!', bg: '#9A3412', border: '#F97316' },
        flood_region: { sym: 'F', bg: '#155E75', border: '#06B6D4' },
        road: { sym: 'A', bg: '#1E293B', border: '#94A3B8' },
      };
      const st = styleMap[cls] || styleMap.building;

      const marker = L.marker([det.lat!, det.lng!], {
        icon: makeDivIcon(st.sym, st.bg, st.border),
      }).addTo(group);

      marker.on('click', () => {
        setSelected({
          title: det.label,
          category: `AI Detection · ${det.object_class.replace('_', ' ')}`,
          lat: det.lat!,
          lng: det.lng!,
          details: {
            Confidence: `${(det.confidence * 100).toFixed(1)}%`,
            GeorefErrorEst: `${det.georef_error_estimate_m ?? 'N/A'} m`,
            Timestamp: new Date(det.created_at).toLocaleTimeString(),
          },
        });
      });
    }

    // 3. High-Risk Priority Zones & Damage Assessment Circles
    if (visible.risk) {
      for (const plan of resourcePlans) {
        const color =
          plan.priority_level === 'CRITICAL'
            ? '#EF4444'
            : plan.priority_level === 'HIGH'
            ? '#F97316'
            : '#F59E0B';
        const circle = L.circle([plan.lat, plan.lng], {
          radius: 260,
          color,
          weight: 2,
          fillColor: color,
          fillOpacity: 0.16,
        }).addTo(group);

        circle.on('click', () => {
          setSelected({
            title: plan.zone_name,
            category: `High-Risk Priority Zone (${plan.priority_level})`,
            lat: plan.lat,
            lng: plan.lng,
            details: {
              PriorityScore: `${plan.priority_score}/100`,
              AffectedPopulation: plan.affected_population,
              DamageSeverity: `Level ${plan.damage_severity}/5`,
              NearestHospital: `${plan.nearest_hospital_km} km`,
              RoadAccessibility: plan.road_accessibility,
              RecommendedRoute: plan.recommended_route,
            },
          });
        });
      }
    }
  }, [layers, georefDetections, resourcePlans, visible, mission.center_lat, mission.center_lng]);

  const toggleLayer = (key: LayerKey) => {
    setVisible((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B1120] px-5 py-3.5 rounded-lg">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Disaster Intelligence Map</h1>
          <p className="text-xs text-slate-400">
            Georeferenced AI detections ({georefDetections.length} mapped,{' '}
            {detections.length - georefDetections.length} excluded due to missing metadata), road accessibility, and critical facilities.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {LAYER_TOGGLES.map((lt) => (
            <button
              key={lt.key}
              type="button"
              onClick={() => toggleLayer(lt.key)}
              className={`px-2.5 py-1.5 text-xs rounded border transition-colors whitespace-nowrap ${
                visible[lt.key]
                  ? 'border-slate-600 bg-slate-800 text-slate-100'
                  : 'border-slate-800 bg-[#060A13] text-slate-500'
              }`}
            >
              <span
                className="inline-block w-2 h-2 rounded-xs mr-1.5"
                style={{ backgroundColor: visible[lt.key] ? lt.color : '#475569' }}
              />
              {lt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Map Canvas */}
        <div className="lg:col-span-8 border border-slate-800 bg-[#0B1120] rounded-lg overflow-hidden relative">
          <div ref={mapContainerRef} className="w-full h-[560px]" />
          <div className="border-t border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400 font-mono bg-[#060A13]">
            <span>
              Legend: P=Person · V=Vehicle · B=Building · !=Damaged Infra · H=Hospital · S=Shelter · R=Rescue Hub
            </span>
            <span>Green Line = Clear Road · Red Dashed = Flooded/Collapsed Road</span>
          </div>
        </div>

        {/* Location Inspector Side Panel */}
        <div className="lg:col-span-4 border border-slate-800 bg-[#0B1120] p-5 rounded-lg flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-slate-100">Location &amp; Object Inspector</h2>
              </div>
              <Layers className="w-4 h-4 text-slate-500" />
            </div>

            {selected ? (
              <div className="space-y-3">
                <div>
                  <div className="text-xs font-mono text-cyan-400">{selected.category}</div>
                  <h3 className="text-base font-semibold text-slate-100 mt-0.5">{selected.title}</h3>
                  <div className="text-xs font-mono text-slate-400 mt-1">
                    {selected.lat.toFixed(6)}°, {selected.lng.toFixed(6)}°
                  </div>
                </div>
                <div className="border-t border-slate-800 pt-3 space-y-2">
                  {Object.entries(selected.details).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3 text-xs border-b border-slate-800/60 pb-1.5">
                      <span className="text-slate-400">{k}</span>
                      <span className="font-mono text-slate-100 text-right">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-400 py-4">
                Select any marker, road segment, flood polygon, or high-risk priority circle on the map to inspect its real-world coordinates, confidence metrics, and accessibility status.
              </div>
            )}

            {/* Quick Priority Sectors List */}
            <div className="border-t border-slate-800 pt-4 space-y-2.5">
              <div className="text-xs font-semibold text-slate-300">Priority Risk Sectors</div>
              {resourcePlans.length === 0 ? (
                <div className="space-y-2">
                  {damages.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        if (d.lat !== null && d.lng !== null && mapRef.current) {
                          mapRef.current.flyTo([d.lat, d.lng], 16);
                          setSelected({
                            title: d.zone_name,
                            category: `Damage Assessment · ${d.category}`,
                            lat: d.lat,
                            lng: d.lng,
                            details: {
                              Severity: `Level ${d.severity_level}/5`,
                              Confidence: `${(d.confidence * 100).toFixed(1)}%`,
                              Origin: d.source === 'human_verified' ? 'Human Verified' : 'AI Prediction',
                              Summary: d.ai_summary,
                            },
                          });
                        }
                      }}
                      className="w-full text-left p-2.5 rounded border border-slate-800 bg-[#060A13] hover:border-cyan-500/50 transition-colors"
                    >
                      <div className="text-xs font-medium text-slate-100 truncate">{d.zone_name}</div>
                      <div className="mt-1">
                        <SeverityIndicator level={d.severity_level} />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {resourcePlans.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (mapRef.current) mapRef.current.flyTo([p.lat, p.lng], 16);
                        setSelected({
                          title: p.zone_name,
                          category: `Priority Zone (${p.priority_level})`,
                          lat: p.lat,
                          lng: p.lng,
                          details: {
                            Score: `${p.priority_score}/100`,
                            Population: p.affected_population,
                            NearestHospital: `${p.nearest_hospital_km} km`,
                            Route: p.recommended_route,
                          },
                        });
                      }}
                      className="w-full text-left p-2.5 rounded border border-slate-800 bg-[#060A13] hover:border-cyan-500/50 transition-colors"
                    >
                      <div className="text-xs font-medium text-slate-100 truncate">{p.zone_name}</div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                        <PriorityIndicator level={p.priority_level} score={p.priority_score} />
                        <AccessibilityText status={p.road_accessibility} />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
