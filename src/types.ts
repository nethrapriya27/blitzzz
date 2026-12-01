export type DisasterType =
  | 'Flood'
  | 'Earthquake'
  | 'Cyclone'
  | 'Infrastructure Damage'
  | 'Multi-Hazard';

export type ObjectClass =
  | 'human'
  | 'vehicle'
  | 'building'
  | 'road'
  | 'flood_region'
  | 'damaged_infrastructure';

export type DamageSeverityLevel = 1 | 2 | 3 | 4 | 5;

export const DAMAGE_LABELS: Record<DamageSeverityLevel, string> = {
  1: 'No visible damage',
  2: 'Minor damage',
  3: 'Moderate damage',
  4: 'Severe damage',
  5: 'Completely destroyed',
};

export interface Mission {
  id: string;
  name: string;
  disaster_type: DisasterType;
  region_name: string;
  center_lat: number;
  center_lng: number;
  is_demo: number;
  status: 'ready' | 'processing' | 'completed';
  created_at: string;
}

export interface CameraMetadata {
  gnss_lat: number | null;
  gnss_lng: number | null;
  altitude_m: number | null;
  yaw_deg: number | null;
  pitch_deg: number | null;
  roll_deg: number | null;
  focal_length_mm: number | null;
  sensor_width_mm: number | null;
  sensor_height_mm: number | null;
}

export interface MediaAsset extends CameraMetadata {
  id: string;
  mission_id: string;
  kind: 'satellite_before' | 'satellite_after' | 'uav_image' | 'uav_video' | 'annotated_video';
  filename: string;
  url: string;
  mime_type: string;
  width: number;
  height: number;
  captured_at: string;
  metadata_complete: number;
  pair_id?: string | null;
}

export interface DetectionRecord {
  id: string;
  mission_id: string;
  asset_id: string;
  frame_index: number;
  frame_timestamp_s: number;
  object_class: ObjectClass;
  label: string;
  confidence: number;
  bbox_x: number; // normalized [0..1] left
  bbox_y: number; // normalized [0..1] top
  bbox_w: number; // normalized [0..1] width
  bbox_h: number; // normalized [0..1] height
  lat: number | null;
  lng: number | null;
  georef_status: 'georeferenced' | 'insufficient_metadata';
  georef_reason?: string;
  georef_error_estimate_m: number | null;
  created_at: string;
}

export interface DamageAssessment {
  id: string;
  mission_id: string;
  asset_id: string | null;
  zone_name: string;
  category: 'building' | 'road' | 'flood' | 'infrastructure';
  severity_level: DamageSeverityLevel;
  confidence: number;
  ai_summary: string;
  source: 'ai_prediction' | 'human_verified';
  verified_by: string | null;
  verified_at: string | null;
  lat: number | null;
  lng: number | null;
  affected_area_sq_m: number;
}

export interface GeorefGcpEvaluation {
  id: string;
  mission_id: string;
  gcp_name: string;
  pixel_u: number;
  pixel_v: number;
  expected_lat: number;
  expected_lng: number;
  estimated_lat: number | null;
  estimated_lng: number | null;
  error_m: number | null;
  meets_10m_target: boolean;
}

export interface GeoLayer {
  id: string;
  mission_id: string;
  layer_type:
    | 'road_network'
    | 'hospital'
    | 'shelter'
    | 'population_zone'
    | 'rescue_resource'
    | 'flood_extent';
  name: string;
  geojson_text: string;
  created_at: string;
}

export type AgentId =
  | 'agent_1_image'
  | 'agent_2_damage'
  | 'agent_3_geospatial'
  | 'agent_4_risk'
  | 'agent_5_response'
  | 'agent_6_coordinator';

export interface AgentOutput {
  id: string;
  run_id: string;
  agent_id: AgentId;
  agent_name: string;
  status: 'completed' | 'warning' | 'failed';
  duration_ms: number;
  summary_text: string;
  structured_output_json: string;
}

export interface AgentRun {
  id: string;
  mission_id: string;
  run_timestamp: string;
  status: 'completed' | 'failed';
  overall_confidence: number;
  coordinator_synthesis_json: string;
  conflicts_resolved_json: string;
  outputs?: AgentOutput[];
}

export interface RecommendedResourceItem {
  resource_type:
    | 'Rescue Teams'
    | 'Ambulances'
    | 'Medical Supplies'
    | 'Food & Water Kits'
    | 'Emergency Shelters'
    | 'Rescue Vehicles / Boats';
  quantity: number;
  unit: string;
}

export interface ResourcePlan {
  id: string;
  mission_id: string;
  run_id: string;
  zone_name: string;
  lat: number;
  lng: number;
  priority_score: number;
  priority_level: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';
  affected_population: number;
  damage_severity: DamageSeverityLevel;
  nearest_hospital_km: number;
  road_accessibility: 'ACCESSIBLE' | 'PARTIALLY_BLOCKED' | 'SEVERELY_RESTRICTED' | 'ISOLATED';
  recommended_route: string;
  recommended_resources_json: string;
  explanation: string;
  confirmation_status: 'pending_human_confirmation' | 'approved' | 'modified' | 'rejected';
  confirmed_by: string | null;
  confirmed_at: string | null;
  notes: string | null;
}

export interface VideoFrameAnalysis {
  frame_index: number;
  timestamp_s: number;
  frame_url: string;
  detections_count: number;
  classes: Record<string, number>;
}

export interface VideoJob {
  id: string;
  mission_id: string;
  asset_id: string;
  source_url: string;
  annotated_video_url: string | null;
  duration_s: number;
  fps: number;
  frames_extracted: number;
  total_detections: number;
  status: 'completed' | 'processing' | 'failed';
  frames_json: string;
  created_at: string;
}
