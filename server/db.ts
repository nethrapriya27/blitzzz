import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'vanguard.db');
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS missions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      disaster_type TEXT NOT NULL,
      region_name TEXT NOT NULL,
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ready',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      filename TEXT NOT NULL,
      url TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      width INTEGER NOT NULL DEFAULT 1280,
      height INTEGER NOT NULL DEFAULT 720,
      gnss_lat REAL,
      gnss_lng REAL,
      altitude_m REAL,
      yaw_deg REAL,
      pitch_deg REAL,
      roll_deg REAL,
      focal_length_mm REAL,
      sensor_width_mm REAL,
      sensor_height_mm REAL,
      captured_at TEXT NOT NULL,
      metadata_complete INTEGER NOT NULL DEFAULT 0,
      pair_id TEXT,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS detections (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      frame_index INTEGER NOT NULL DEFAULT 0,
      frame_timestamp_s REAL NOT NULL DEFAULT 0,
      object_class TEXT NOT NULL,
      label TEXT NOT NULL,
      confidence REAL NOT NULL,
      bbox_x REAL NOT NULL,
      bbox_y REAL NOT NULL,
      bbox_w REAL NOT NULL,
      bbox_h REAL NOT NULL,
      lat REAL,
      lng REAL,
      georef_status TEXT NOT NULL,
      georef_reason TEXT,
      georef_error_estimate_m REAL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS damage_assessments (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      asset_id TEXT,
      zone_name TEXT NOT NULL,
      category TEXT NOT NULL,
      severity_level INTEGER NOT NULL,
      confidence REAL NOT NULL,
      ai_summary TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'ai_prediction',
      verified_by TEXT,
      verified_at TEXT,
      lat REAL,
      lng REAL,
      affected_area_sq_m REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS georef_gcp_evaluations (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      gcp_name TEXT NOT NULL,
      pixel_u REAL NOT NULL,
      pixel_v REAL NOT NULL,
      expected_lat REAL NOT NULL,
      expected_lng REAL NOT NULL,
      estimated_lat REAL,
      estimated_lng REAL,
      error_m REAL,
      meets_10m_target INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS geo_layers (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      layer_type TEXT NOT NULL,
      name TEXT NOT NULL,
      geojson_text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      run_timestamp TEXT NOT NULL,
      status TEXT NOT NULL,
      overall_confidence REAL NOT NULL,
      coordinator_synthesis_json TEXT NOT NULL,
      conflicts_resolved_json TEXT NOT NULL,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_outputs (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      status TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      summary_text TEXT NOT NULL,
      structured_output_json TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS resource_plans (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      zone_name TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      priority_score REAL NOT NULL,
      priority_level TEXT NOT NULL,
      affected_population INTEGER NOT NULL,
      damage_severity INTEGER NOT NULL,
      nearest_hospital_km REAL NOT NULL,
      road_accessibility TEXT NOT NULL,
      recommended_route TEXT NOT NULL,
      recommended_resources_json TEXT NOT NULL,
      explanation TEXT NOT NULL,
      confirmation_status TEXT NOT NULL DEFAULT 'pending_human_confirmation',
      confirmed_by TEXT,
      confirmed_at TEXT,
      notes TEXT,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS video_jobs (
      id TEXT PRIMARY KEY,
      mission_id TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      source_url TEXT NOT NULL,
      annotated_video_url TEXT,
      duration_s REAL NOT NULL,
      fps REAL NOT NULL,
      frames_extracted INTEGER NOT NULL,
      total_detections INTEGER NOT NULL,
      status TEXT NOT NULL,
      frames_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE CASCADE
    );
  `);
}
