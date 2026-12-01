import type {
  AgentRun,
  DamageAssessment,
  DetectionRecord,
  GeoLayer,
  GeorefGcpEvaluation,
  MediaAsset,
  Mission,
  ResourcePlan,
  VideoJob,
} from './types';

export interface MissionStateBundle {
  mission: Mission;
  assets: MediaAsset[];
  detections: DetectionRecord[];
  damages: DamageAssessment[];
  gcps: GeorefGcpEvaluation[];
  layers: GeoLayer[];
  latestRun: AgentRun | null;
  resourcePlans: ResourcePlan[];
  videoJobs: VideoJob[];
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as any).error || `Request failed with status ${res.status}`);
  }
  return data as T;
}

export async function fetchMissions(): Promise<Mission[]> {
  const data = await handleJson<{ missions: Mission[] }>(await fetch('/api/missions'));
  return data.missions;
}

export async function createMission(payload: {
  name: string;
  disaster_type: Mission['disaster_type'];
  region_name: string;
  center_lat: number;
  center_lng: number;
  seed_gis_layers?: boolean;
}): Promise<Mission> {
  const data = await handleJson<{ mission: Mission }>(
    await fetch('/api/missions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return data.mission;
}

export async function fetchMissionState(missionId: string): Promise<MissionStateBundle> {
  return handleJson<MissionStateBundle>(await fetch(`/api/missions/${missionId}/state`));
}

export async function uploadMissionFile(missionId: string, formData: FormData) {
  return handleJson<any>(
    await fetch(`/api/missions/${missionId}/upload`, {
      method: 'POST',
      body: formData,
    })
  );
}

export async function updateAssetMetadata(assetId: string, meta: Record<string, number | null>) {
  return handleJson<any>(
    await fetch(`/api/assets/${assetId}/metadata`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(meta),
    })
  );
}

export async function runAssetDetection(assetId: string) {
  return handleJson<{ detections: DetectionRecord[]; damage_assessments: DamageAssessment[] }>(
    await fetch(`/api/assets/${assetId}/detect`, { method: 'POST' })
  );
}

export async function runVideoProcessing(assetId: string) {
  return handleJson<{ videoJob: VideoJob }>(
    await fetch(`/api/assets/${assetId}/process-video`, { method: 'POST' })
  );
}

export async function compareBeforeAfter(
  missionId: string,
  beforeAssetId: string,
  afterAssetId: string
) {
  return handleJson<{
    comparison: {
      change_summary: string;
      inundation_increase_pct: number;
      newly_damaged_structures: string[];
      severed_corridors: string[];
      preserved_assets: string[];
    };
  }>(
    await fetch(`/api/missions/${missionId}/compare-before-after`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ before_asset_id: beforeAssetId, after_asset_id: afterAssetId }),
    })
  );
}

export async function verifyDamageAssessment(
  damageId: string,
  payload: { severity_level: number; verified_by: string; notes?: string }
) {
  return handleJson<{ assessment: DamageAssessment }>(
    await fetch(`/api/damage/${damageId}/verify`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
}

export async function runFullPipeline(missionId: string) {
  return handleJson<any>(
    await fetch(`/api/missions/${missionId}/run-pipeline`, { method: 'POST' })
  );
}

export async function confirmResourcePlan(
  planId: string,
  payload: {
    confirmation_status: 'approved' | 'modified' | 'rejected';
    confirmed_by: string;
    notes?: string;
    recommended_resources_json?: string;
  }
) {
  return handleJson<{ plan: ResourcePlan }>(
    await fetch(`/api/resources/${planId}/confirm`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
}

export async function evaluateGcp(
  missionId: string,
  payload: {
    asset_id: string;
    gcp_name: string;
    pixel_u: number;
    pixel_v: number;
    expected_lat: number;
    expected_lng: number;
  }
) {
  return handleJson<{ gcp: GeorefGcpEvaluation }>(
    await fetch(`/api/missions/${missionId}/georef/evaluate-gcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
}
