import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  analyzeDisasterImageWithGemini,
  compareBeforeAfterWithGemini,
  runSixAgentCollaboration,
} from './server/ai.ts';
import { db, initDatabase } from './server/db.ts';
import { DEMO_MISSION_ID, getDemoGeoLayers, seedDemoMissionIfEmpty } from './server/demoSeed.ts';
import {
  detectionsToCSV,
  detectionsToGeoJSON,
  haversineDistanceM,
  isMetadataComplete,
  projectPixelToWGS84,
} from './server/georeferencing.ts';
import { analyzeZoneAccessibility } from './server/geospatial.ts';
import {
  extractKeyframes,
  probeVideoDuration,
  renderAnnotatedVideo,
} from './server/video.ts';
import type {
  CameraMetadata,
  DamageAssessment,
  DetectionRecord,
  GeoLayer,
  MediaAsset,
} from './src/types.ts';

const PORT = 3000;
const UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.mp4',
  '.mov',
  '.webm',
  '.csv',
  '.geojson',
  '.json',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    cb(null, `${safeId}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      cb(new Error(`Unsupported file extension: ${ext}`));
      return;
    }
    cb(null, true);
  },
});

function resolveConfinedPath(baseDir: string, unsafeSegment: string): string | null {
  const safeName = path.basename(unsafeSegment);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function resolveAssetDiskPath(assetUrl: string): string | null {
  if (assetUrl.startsWith('/src/assets/')) {
    const base = path.resolve(process.cwd(), 'src', 'assets');
    const rel = assetUrl.replace('/src/assets/', '');
    const resolved = path.resolve(base, rel);
    if (!resolved.startsWith(base + path.sep)) return null;
    return resolved;
  }
  if (assetUrl.startsWith('/api/media/uploads/')) {
    return resolveConfinedPath(UPLOAD_DIR, assetUrl.replace('/api/media/uploads/', ''));
  }
  if (assetUrl.startsWith('/api/media/demo/')) {
    const demoDir = path.resolve(process.cwd(), 'data', 'demo');
    return resolveConfinedPath(demoDir, assetUrl.replace('/api/media/demo/', ''));
  }
  return null;
}

function parseOptionalNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim().replace(/^"|"$/g, ''));
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = vals[i] ?? '';
    });
    return row;
  });
}

async function runFullPipelineForMission(missionId: string) {
  const mission = db.prepare('SELECT * FROM missions WHERE id = ?').get(missionId) as any;
  if (!mission) throw new Error('Mission not found');

  const assets = db
    .prepare('SELECT * FROM media_assets WHERE mission_id = ?')
    .all(missionId) as MediaAsset[];
  const layers = db
    .prepare('SELECT * FROM geo_layers WHERE mission_id = ?')
    .all(missionId) as GeoLayer[];

  // 1. Run real Gemini Vision detection on visual image assets (up to 4 key imagery assets for latency efficiency)
  const imageAssets = assets.filter(
    (a) => a.kind === 'uav_image' || a.kind === 'satellite_after'
  );

  for (const asset of imageAssets.slice(0, 4)) {
    const diskPath = resolveAssetDiskPath(asset.url);
    if (!diskPath || !fs.existsSync(diskPath)) continue;

    const vision = await analyzeDisasterImageWithGemini(
      diskPath,
      asset.mime_type,
      `${mission.name} (${mission.disaster_type}) - ${asset.filename}`
    );

    // Clear previous AI detections for this asset and insert newly inferred detections
    db.prepare('DELETE FROM detections WHERE asset_id = ? AND frame_index = 0').run(asset.id);
    const insertDet = db.prepare(
      `INSERT INTO detections (
        id, mission_id, asset_id, frame_index, frame_timestamp_s, object_class, label,
        confidence, bbox_x, bbox_y, bbox_w, bbox_h, lat, lng, georef_status,
        georef_reason, georef_error_estimate_m, created_at
      ) VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const now = new Date().toISOString();
    for (let i = 0; i < vision.detections.length; i++) {
      const d = vision.detections[i];
      const cx = d.bbox_x + d.bbox_w / 2;
      const cy = d.bbox_y + d.bbox_h / 2;
      const geo = projectPixelToWGS84(cx, cy, asset);
      insertDet.run(
        `det-${asset.id}-${Date.now()}-${i}`,
        missionId,
        asset.id,
        d.object_class,
        d.label,
        d.confidence,
        d.bbox_x,
        d.bbox_y,
        d.bbox_w,
        d.bbox_h,
        geo.lat,
        geo.lng,
        geo.status,
        geo.reason ?? null,
        geo.errorEstimateM,
        now
      );
    }

    // Replace unverified AI damage assessments for this asset (preserve human_verified assessments!)
    db.prepare(
      `DELETE FROM damage_assessments WHERE asset_id = ? AND source = 'ai_prediction'`
    ).run(asset.id);
    const insertDmg = db.prepare(
      `INSERT INTO damage_assessments (
        id, mission_id, asset_id, zone_name, category, severity_level, confidence,
        ai_summary, source, verified_by, verified_at, lat, lng, affected_area_sq_m
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ai_prediction', NULL, NULL, ?, ?, ?)`
    );

    const assetCenterGeo = projectPixelToWGS84(0.5, 0.5, asset);
    for (let i = 0; i < vision.damage_assessments.length; i++) {
      const dm = vision.damage_assessments[i];
      insertDmg.run(
        `dmg-${asset.id}-${Date.now()}-${i}`,
        missionId,
        asset.id,
        dm.zone_name,
        dm.category,
        dm.severity_level,
        dm.confidence,
        dm.ai_summary,
        assetCenterGeo.lat ?? mission.center_lat,
        assetCenterGeo.lng ?? mission.center_lng,
        dm.affected_area_sq_m
      );
    }
  }

  // 2. If UAV video exists and no video job yet, run real ffmpeg frame extraction + detection + annotated MP4
  const videoAsset = assets.find((a) => a.kind === 'uav_video');
  if (videoAsset) {
    const existingJob = db
      .prepare('SELECT id FROM video_jobs WHERE asset_id = ?')
      .get(videoAsset.id);
    if (!existingJob) {
      await processVideoAsset(missionId, videoAsset);
    }
  }

  // 3. Gather refreshed detections, damage assessments, and population zones
  const detections = db
    .prepare('SELECT * FROM detections WHERE mission_id = ?')
    .all(missionId) as DetectionRecord[];
  const damages = db
    .prepare('SELECT * FROM damage_assessments WHERE mission_id = ?')
    .all(missionId) as DamageAssessment[];

  const popZones: Array<{ zone_name: string; population: number; lat: number; lng: number }> = [];
  for (const l of layers.filter((x) => x.layer_type === 'population_zone')) {
    try {
      const fc = JSON.parse(l.geojson_text);
      for (const f of fc.features ?? []) {
        if (f.geometry?.type === 'Point') {
          popZones.push({
            zone_name: f.properties?.zone_name || 'Affected Sector',
            population: Number(f.properties?.population || 900),
            lng: f.geometry.coordinates[0],
            lat: f.geometry.coordinates[1],
          });
        }
      }
    } catch {
      // ignore invalid geojson
    }
  }

  const zonesForAccess =
    popZones.length > 0
      ? popZones.map((p) => ({ zone_name: p.zone_name, lat: p.lat, lng: p.lng }))
      : damages
          .filter((d) => d.lat !== null && d.lng !== null)
          .slice(0, 4)
          .map((d) => ({ zone_name: d.zone_name, lat: d.lat!, lng: d.lng! }));

  const accessibility = analyzeZoneAccessibility(zonesForAccess, layers, damages);

  // 4. Execute 6-Agent Collaboration Pipeline
  const multiAgent = await runSixAgentCollaboration({
    missionName: mission.name,
    disasterType: mission.disaster_type,
    assets,
    detections,
    damages,
    accessibility,
    populationByZone: popZones,
  });

  const runId = `run-${Date.now()}`;
  const runTs = new Date().toISOString();
  db.prepare(
    `INSERT INTO agent_runs (
      id, mission_id, run_timestamp, status, overall_confidence,
      coordinator_synthesis_json, conflicts_resolved_json
    ) VALUES (?, ?, ?, 'completed', ?, ?, ?)`
  ).run(
    runId,
    missionId,
    runTs,
    multiAgent.coordinatorSynthesis.overall_confidence,
    JSON.stringify(multiAgent.coordinatorSynthesis),
    JSON.stringify(multiAgent.coordinatorSynthesis.conflicts_resolved)
  );

  const insertAgentOut = db.prepare(
    `INSERT INTO agent_outputs (
      id, run_id, agent_id, agent_name, status, duration_ms, summary_text, structured_output_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const ao of multiAgent.agentOutputs) {
    insertAgentOut.run(
      `${runId}-${ao.agent_id}`,
      runId,
      ao.agent_id,
      ao.agent_name,
      ao.status,
      ao.duration_ms,
      ao.summary_text,
      JSON.stringify(ao.structured_output)
    );
  }

  // Save resource allocation recommendations (always pending human confirmation)
  db.prepare(
    `DELETE FROM resource_plans WHERE mission_id = ? AND confirmation_status = 'pending_human_confirmation'`
  ).run(missionId);
  const insertPlan = db.prepare(
    `INSERT INTO resource_plans (
      id, mission_id, run_id, zone_name, lat, lng, priority_score, priority_level,
      affected_population, damage_severity, nearest_hospital_km, road_accessibility,
      recommended_route, recommended_resources_json, explanation, confirmation_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_human_confirmation')`
  );

  for (let i = 0; i < multiAgent.resourceRecommendations.length; i++) {
    const rec = multiAgent.resourceRecommendations[i];
    insertPlan.run(
      `plan-${runId}-${i}`,
      missionId,
      runId,
      rec.zone_name,
      rec.lat,
      rec.lng,
      rec.priority_score,
      rec.priority_level,
      rec.affected_population,
      rec.damage_severity,
      rec.nearest_hospital_km,
      rec.road_accessibility,
      rec.recommended_route,
      JSON.stringify(rec.recommended_resources),
      rec.explanation
    );
  }

  db.prepare(`UPDATE missions SET status = 'completed' WHERE id = ?`).run(missionId);

  return { runId, multiAgent };
}

async function processVideoAsset(missionId: string, videoAsset: MediaAsset) {
  const diskPath = resolveAssetDiskPath(videoAsset.url);
  if (!diskPath || !fs.existsSync(diskPath)) {
    throw new Error('Video file not found on disk.');
  }
  const jobId = `vjob-${Date.now()}`;
  const { durationS, fps } = await probeVideoDuration(diskPath);
  const frames = await extractKeyframes(diskPath, jobId, 4);

  const detectionsByFrame = new Map<number, DetectionRecord[]>();
  const frameSummaries: Array<{
    frame_index: number;
    timestamp_s: number;
    frame_url: string;
    detections_count: number;
    classes: Record<string, number>;
  }> = [];

  const insertDet = db.prepare(
    `INSERT INTO detections (
      id, mission_id, asset_id, frame_index, frame_timestamp_s, object_class, label,
      confidence, bbox_x, bbox_y, bbox_w, bbox_h, lat, lng, georef_status,
      georef_reason, georef_error_estimate_m, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let totalDetections = 0;
  const now = new Date().toISOString();

  for (const frame of frames) {
    const vision = await analyzeDisasterImageWithGemini(
      frame.filePath,
      'image/jpeg',
      `UAV video frame ${frame.frameIndex + 1} at T+${frame.timestampS}s`
    );

    const frameDets: DetectionRecord[] = [];
    const classes: Record<string, number> = {};

    vision.detections.forEach((d, idx) => {
      const cx = d.bbox_x + d.bbox_w / 2;
      const cy = d.bbox_y + d.bbox_h / 2;
      const geo = projectPixelToWGS84(cx, cy, videoAsset);
      const detId = `vdet-${jobId}-${frame.frameIndex}-${idx}`;
      const rec: DetectionRecord = {
        id: detId,
        mission_id: missionId,
        asset_id: videoAsset.id,
        frame_index: frame.frameIndex,
        frame_timestamp_s: frame.timestampS,
        object_class: d.object_class,
        label: d.label,
        confidence: d.confidence,
        bbox_x: d.bbox_x,
        bbox_y: d.bbox_y,
        bbox_w: d.bbox_w,
        bbox_h: d.bbox_h,
        lat: geo.lat,
        lng: geo.lng,
        georef_status: geo.status,
        georef_reason: geo.reason,
        georef_error_estimate_m: geo.errorEstimateM,
        created_at: now,
      };
      insertDet.run(
        rec.id,
        rec.mission_id,
        rec.asset_id,
        rec.frame_index,
        rec.frame_timestamp_s,
        rec.object_class,
        rec.label,
        rec.confidence,
        rec.bbox_x,
        rec.bbox_y,
        rec.bbox_w,
        rec.bbox_h,
        rec.lat,
        rec.lng,
        rec.georef_status,
        rec.georef_reason ?? null,
        rec.georef_error_estimate_m,
        rec.created_at
      );
      frameDets.push(rec);
      classes[d.object_class] = (classes[d.object_class] || 0) + 1;
      totalDetections++;
    });

    detectionsByFrame.set(frame.frameIndex, frameDets);
    frameSummaries.push({
      frame_index: frame.frameIndex,
      timestamp_s: frame.timestampS,
      frame_url: frame.publicUrl,
      detections_count: frameDets.length,
      classes,
    });
  }

  const annotatedVideoUrl = await renderAnnotatedVideo(frames, detectionsByFrame, jobId);

  db.prepare(
    `INSERT INTO video_jobs (
      id, mission_id, asset_id, source_url, annotated_video_url, duration_s, fps,
      frames_extracted, total_detections, status, frames_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
  ).run(
    jobId,
    missionId,
    videoAsset.id,
    videoAsset.url,
    annotatedVideoUrl,
    durationS,
    fps,
    frames.length,
    totalDetections,
    JSON.stringify(frameSummaries),
    now
  );

  return db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(jobId);
}

async function startServer() {
  initDatabase();
  await seedDemoMissionIfEmpty();

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Secure static media routes with path confinement
  app.get('/api/media/uploads/:file', (req, res) => {
    const resolved = resolveConfinedPath(UPLOAD_DIR, req.params.file);
    if (!resolved || !fs.existsSync(resolved)) return res.status(404).json({ error: 'File not found' });
    res.sendFile(resolved);
  });

  app.get('/api/media/demo/:file', (req, res) => {
    const demoDir = path.resolve(process.cwd(), 'data', 'demo');
    const resolved = resolveConfinedPath(demoDir, req.params.file);
    if (!resolved || !fs.existsSync(resolved)) return res.status(404).json({ error: 'Demo media not found' });
    res.sendFile(resolved);
  });

  app.get('/api/media/annotated/:file', (req, res) => {
    const annDir = path.resolve(process.cwd(), 'data', 'annotated_videos');
    const resolved = resolveConfinedPath(annDir, req.params.file);
    if (!resolved || !fs.existsSync(resolved)) return res.status(404).json({ error: 'Annotated video not found' });
    res.sendFile(resolved);
  });

  app.get('/api/media/frames/:jobId/:file', (req, res) => {
    const safeJob = path.basename(req.params.jobId);
    const frameBase = path.resolve(process.cwd(), 'data', 'video_frames', safeJob);
    const resolved = resolveConfinedPath(frameBase, req.params.file);
    if (!resolved || !fs.existsSync(resolved)) return res.status(404).json({ error: 'Frame not found' });
    res.sendFile(resolved);
  });

  // List missions
  app.get('/api/missions', (_req, res) => {
    const missions = db.prepare('SELECT * FROM missions ORDER BY created_at DESC').all();
    res.json({ missions });
  });

  // Create new mission
  app.post('/api/missions', (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(120),
      disaster_type: z.enum(['Flood', 'Earthquake', 'Cyclone', 'Infrastructure Damage', 'Multi-Hazard']),
      region_name: z.string().min(2).max(120),
      center_lat: z.number().min(-90).max(90),
      center_lng: z.number().min(-180).max(180),
      seed_gis_layers: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid mission payload', details: parsed.error.issues });
    }
    const id = `mission-${Date.now()}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO missions (id, name, disaster_type, region_name, center_lat, center_lng, is_demo, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'ready', ?)`
    ).run(
      id,
      parsed.data.name,
      parsed.data.disaster_type,
      parsed.data.region_name,
      parsed.data.center_lat,
      parsed.data.center_lng,
      now
    );

    if (parsed.data.seed_gis_layers) {
      const demo = getDemoGeoLayers();
      db.prepare(
        `INSERT INTO geo_layers (id, mission_id, layer_type, name, geojson_text, created_at)
         VALUES (?, ?, 'hospital', 'Baseline Emergency Facilities', ?, ?)`
      ).run(`layer-${Date.now()}-h`, id, JSON.stringify(demo.hospitals), now);
    }

    const mission = db.prepare('SELECT * FROM missions WHERE id = ?').get(id);
    res.status(201).json({ mission });
  });

  // Full mission state bundle
  app.get('/api/missions/:id/state', (req, res) => {
    const { id } = req.params;
    const mission = db.prepare('SELECT * FROM missions WHERE id = ?').get(id);
    if (!mission) return res.status(404).json({ error: 'Mission not found' });

    const assets = db.prepare('SELECT * FROM media_assets WHERE mission_id = ? ORDER BY captured_at DESC').all(id);
    const detections = db.prepare('SELECT * FROM detections WHERE mission_id = ? ORDER BY created_at DESC').all(id);
    const damages = db.prepare('SELECT * FROM damage_assessments WHERE mission_id = ? ORDER BY severity_level DESC').all(id);
    const gcps = db.prepare('SELECT * FROM georef_gcp_evaluations WHERE mission_id = ?').all(id);
    const layers = db.prepare('SELECT * FROM geo_layers WHERE mission_id = ?').all(id);
    const latestRun = db
      .prepare('SELECT * FROM agent_runs WHERE mission_id = ? ORDER BY run_timestamp DESC LIMIT 1')
      .get(id) as any;
    const agentOutputs = latestRun
      ? db.prepare('SELECT * FROM agent_outputs WHERE run_id = ?').all(latestRun.id)
      : [];
    const resourcePlans = db
      .prepare('SELECT * FROM resource_plans WHERE mission_id = ? ORDER BY priority_score DESC')
      .all(id);
    const videoJobs = db
      .prepare('SELECT * FROM video_jobs WHERE mission_id = ? ORDER BY created_at DESC')
      .all(id);

    res.json({
      mission,
      assets,
      detections,
      damages,
      gcps,
      layers,
      latestRun: latestRun ? { ...latestRun, outputs: agentOutputs } : null,
      resourcePlans,
      videoJobs,
    });
  });

  // Upload multimodal media / GIS / CSV file
  app.post('/api/missions/:id/upload', upload.single('file'), async (req, res) => {
    try {
      const { id: missionId } = req.params;
      const mission = db.prepare('SELECT * FROM missions WHERE id = ?').get(missionId) as any;
      if (!mission) return res.status(404).json({ error: 'Mission not found' });
      if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

      const ext = path.extname(req.file.originalname).toLowerCase();
      const now = new Date().toISOString();

      // Handle GeoJSON GIS layers
      if (ext === '.geojson' || ext === '.json') {
        const text = fs.readFileSync(req.file.path, 'utf-8');
        const parsed = JSON.parse(text);
        if (!parsed || parsed.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) {
          return res.status(400).json({ error: 'Invalid GeoJSON: expected a FeatureCollection.' });
        }
        const layerType = String(req.body.layer_type || 'road_network');
        const layerId = `layer-${Date.now()}`;
        db.prepare(
          `INSERT INTO geo_layers (id, mission_id, layer_type, name, geojson_text, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(layerId, missionId, layerType, req.file.originalname, JSON.stringify(parsed), now);
        return res.status(201).json({
          kind: 'geo_layer',
          layer: db.prepare('SELECT * FROM geo_layers WHERE id = ?').get(layerId),
        });
      }

      // Handle CSV data (Population / Hospitals / Shelters / GNSS Metadata)
      if (ext === '.csv') {
        const text = fs.readFileSync(req.file.path, 'utf-8');
        const rows = parseCsvRows(text);
        if (rows.length === 0) {
          return res.status(400).json({ error: 'CSV contains no data rows.' });
        }

        const csvKind = String(req.body.layer_type || 'population_zone');
        const features = rows
          .filter((r) => Number.isFinite(Number(r.lat ?? r.latitude)) && Number.isFinite(Number(r.lng ?? r.longitude)))
          .map((r) => ({
            type: 'Feature',
            properties: r,
            geometry: {
              type: 'Point',
              coordinates: [Number(r.lng ?? r.longitude), Number(r.lat ?? r.latitude)],
            },
          }));

        if (features.length === 0) {
          return res.status(400).json({ error: 'CSV rows must include numeric lat/lng or latitude/longitude columns.' });
        }

        const layerId = `layer-csv-${Date.now()}`;
        db.prepare(
          `INSERT INTO geo_layers (id, mission_id, layer_type, name, geojson_text, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          layerId,
          missionId,
          csvKind,
          req.file.originalname,
          JSON.stringify({ type: 'FeatureCollection', features }),
          now
        );
        return res.status(201).json({
          kind: 'geo_layer',
          layer: db.prepare('SELECT * FROM geo_layers WHERE id = ?').get(layerId),
        });
      }

      // Handle Image or Video media assets
      const meta: CameraMetadata = {
        gnss_lat: parseOptionalNumber(req.body.gnss_lat),
        gnss_lng: parseOptionalNumber(req.body.gnss_lng),
        altitude_m: parseOptionalNumber(req.body.altitude_m),
        yaw_deg: parseOptionalNumber(req.body.yaw_deg),
        pitch_deg: parseOptionalNumber(req.body.pitch_deg),
        roll_deg: parseOptionalNumber(req.body.roll_deg),
        focal_length_mm: parseOptionalNumber(req.body.focal_length_mm),
        sensor_width_mm: parseOptionalNumber(req.body.sensor_width_mm),
        sensor_height_mm: parseOptionalNumber(req.body.sensor_height_mm),
      };
      const metaCheck = isMetadataComplete(meta);
      const isVideo = ['.mp4', '.mov', '.webm'].includes(ext);
      const kind = isVideo
        ? 'uav_video'
        : String(req.body.kind || 'uav_image');

      const assetId = `asset-${Date.now()}`;
      const publicUrl = `/api/media/uploads/${path.basename(req.file.path)}`;

      db.prepare(
        `INSERT INTO media_assets (
          id, mission_id, kind, filename, url, mime_type, width, height,
          gnss_lat, gnss_lng, altitude_m, yaw_deg, pitch_deg, roll_deg,
          focal_length_mm, sensor_width_mm, sensor_height_mm, captured_at, metadata_complete, pair_id
        ) VALUES (?, ?, ?, ?, ?, ?, 1280, 720, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        assetId,
        missionId,
        kind,
        req.file.originalname,
        publicUrl,
        req.file.mimetype || (isVideo ? 'video/mp4' : 'image/jpeg'),
        meta.gnss_lat,
        meta.gnss_lng,
        meta.altitude_m,
        meta.yaw_deg,
        meta.pitch_deg,
        meta.roll_deg,
        meta.focal_length_mm,
        meta.sensor_width_mm,
        meta.sensor_height_mm,
        now,
        metaCheck.valid ? 1 : 0,
        req.body.pair_id || null
      );

      const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(assetId);
      res.status(201).json({ kind: 'media_asset', asset, metadata_missing: metaCheck.missing });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Upload failed' });
    }
  });

  // Update camera/GNSS metadata on an asset and re-project its detections
  app.patch('/api/assets/:assetId/metadata', (req, res) => {
    const { assetId } = req.params;
    const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(assetId) as MediaAsset | undefined;
    if (!asset) return res.status(404).json({ error: 'Asset not found' });

    const meta: CameraMetadata = {
      gnss_lat: parseOptionalNumber(req.body.gnss_lat),
      gnss_lng: parseOptionalNumber(req.body.gnss_lng),
      altitude_m: parseOptionalNumber(req.body.altitude_m),
      yaw_deg: parseOptionalNumber(req.body.yaw_deg),
      pitch_deg: parseOptionalNumber(req.body.pitch_deg),
      roll_deg: parseOptionalNumber(req.body.roll_deg),
      focal_length_mm: parseOptionalNumber(req.body.focal_length_mm),
      sensor_width_mm: parseOptionalNumber(req.body.sensor_width_mm),
      sensor_height_mm: parseOptionalNumber(req.body.sensor_height_mm),
    };
    const check = isMetadataComplete(meta);

    db.prepare(
      `UPDATE media_assets SET
        gnss_lat = ?, gnss_lng = ?, altitude_m = ?, yaw_deg = ?, pitch_deg = ?, roll_deg = ?,
        focal_length_mm = ?, sensor_width_mm = ?, sensor_height_mm = ?, metadata_complete = ?
       WHERE id = ?`
    ).run(
      meta.gnss_lat,
      meta.gnss_lng,
      meta.altitude_m,
      meta.yaw_deg,
      meta.pitch_deg,
      meta.roll_deg,
      meta.focal_length_mm,
      meta.sensor_width_mm,
      meta.sensor_height_mm,
      check.valid ? 1 : 0,
      assetId
    );

    // Re-georeference detections attached to this asset
    const dets = db.prepare('SELECT * FROM detections WHERE asset_id = ?').all(assetId) as DetectionRecord[];
    const updDet = db.prepare(
      `UPDATE detections SET lat = ?, lng = ?, georef_status = ?, georef_reason = ?, georef_error_estimate_m = ? WHERE id = ?`
    );
    for (const d of dets) {
      const geo = projectPixelToWGS84(d.bbox_x + d.bbox_w / 2, d.bbox_y + d.bbox_h / 2, meta);
      updDet.run(geo.lat, geo.lng, geo.status, geo.reason ?? null, geo.errorEstimateM, d.id);
    }

    res.json({
      asset: db.prepare('SELECT * FROM media_assets WHERE id = ?').get(assetId),
      metadata_valid: check.valid,
      missing: check.missing,
      reprojected_count: dets.length,
    });
  });

  // Run AI Object Detection + Georeferencing on a single image asset
  app.post('/api/assets/:assetId/detect', async (req, res) => {
    try {
      const { assetId } = req.params;
      const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(assetId) as MediaAsset | undefined;
      if (!asset) return res.status(404).json({ error: 'Asset not found' });

      const diskPath = resolveAssetDiskPath(asset.url);
      if (!diskPath || !fs.existsSync(diskPath)) {
        return res.status(404).json({ error: 'Asset image file not found on disk' });
      }

      const vision = await analyzeDisasterImageWithGemini(
        diskPath,
        asset.mime_type,
        asset.filename
      );

      db.prepare('DELETE FROM detections WHERE asset_id = ? AND frame_index = 0').run(asset.id);
      const insertDet = db.prepare(
        `INSERT INTO detections (
          id, mission_id, asset_id, frame_index, frame_timestamp_s, object_class, label,
          confidence, bbox_x, bbox_y, bbox_w, bbox_h, lat, lng, georef_status,
          georef_reason, georef_error_estimate_m, created_at
        ) VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const now = new Date().toISOString();
      const createdDets: any[] = [];

      for (let i = 0; i < vision.detections.length; i++) {
        const d = vision.detections[i];
        const geo = projectPixelToWGS84(d.bbox_x + d.bbox_w / 2, d.bbox_y + d.bbox_h / 2, asset);
        const detId = `det-${asset.id}-${Date.now()}-${i}`;
        insertDet.run(
          detId,
          asset.mission_id,
          asset.id,
          d.object_class,
          d.label,
          d.confidence,
          d.bbox_x,
          d.bbox_y,
          d.bbox_w,
          d.bbox_h,
          geo.lat,
          geo.lng,
          geo.status,
          geo.reason ?? null,
          geo.errorEstimateM,
          now
        );
        createdDets.push(db.prepare('SELECT * FROM detections WHERE id = ?').get(detId));
      }

      db.prepare(`DELETE FROM damage_assessments WHERE asset_id = ? AND source = 'ai_prediction'`).run(asset.id);
      const insertDmg = db.prepare(
        `INSERT INTO damage_assessments (
          id, mission_id, asset_id, zone_name, category, severity_level, confidence,
          ai_summary, source, verified_by, verified_at, lat, lng, affected_area_sq_m
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ai_prediction', NULL, NULL, ?, ?, ?)`
      );
      const centerGeo = projectPixelToWGS84(0.5, 0.5, asset);
      for (let i = 0; i < vision.damage_assessments.length; i++) {
        const dm = vision.damage_assessments[i];
        insertDmg.run(
          `dmg-${asset.id}-${Date.now()}-${i}`,
          asset.mission_id,
          asset.id,
          dm.zone_name,
          dm.category,
          dm.severity_level,
          dm.confidence,
          dm.ai_summary,
          centerGeo.lat,
          centerGeo.lng,
          dm.affected_area_sq_m
        );
      }

      res.json({
        detections: createdDets,
        damage_assessments: db.prepare('SELECT * FROM damage_assessments WHERE asset_id = ?').all(asset.id),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Detection inference failed' });
    }
  });

  // Before-and-After comparison using Gemini Vision
  app.post('/api/missions/:id/compare-before-after', async (req, res) => {
    try {
      const { before_asset_id, after_asset_id } = req.body;
      const before = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(before_asset_id) as MediaAsset | undefined;
      const after = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(after_asset_id) as MediaAsset | undefined;
      if (!before || !after) return res.status(404).json({ error: 'Before or after image asset not found' });

      const bPath = resolveAssetDiskPath(before.url);
      const aPath = resolveAssetDiskPath(after.url);
      if (!bPath || !aPath || !fs.existsSync(bPath) || !fs.existsSync(aPath)) {
        return res.status(404).json({ error: 'Image files missing on disk' });
      }

      const comparison = await compareBeforeAfterWithGemini(bPath, aPath, `${before.filename} vs ${after.filename}`);
      res.json({ comparison });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Comparison failed' });
    }
  });

  // Human verification / override of AI damage assessment
  app.patch('/api/damage/:damageId/verify', (req, res) => {
    const schema = z.object({
      severity_level: z.number().int().min(1).max(5),
      verified_by: z.string().min(2).max(80),
      notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid verification payload' });

    const existing = db.prepare('SELECT * FROM damage_assessments WHERE id = ?').get(req.params.damageId) as DamageAssessment | undefined;
    if (!existing) return res.status(404).json({ error: 'Damage assessment not found' });

    const now = new Date().toISOString();
    const updatedSummary = parsed.data.notes
      ? `${existing.ai_summary} [Verified note: ${parsed.data.notes}]`
      : existing.ai_summary;

    db.prepare(
      `UPDATE damage_assessments
       SET severity_level = ?, source = 'human_verified', verified_by = ?, verified_at = ?, ai_summary = ?
       WHERE id = ?`
    ).run(parsed.data.severity_level, parsed.data.verified_by, now, updatedSummary, req.params.damageId);

    res.json({ assessment: db.prepare('SELECT * FROM damage_assessments WHERE id = ?').get(req.params.damageId) });
  });

  // Video Analytics processing endpoint (ffmpeg extraction + Gemini Vision + annotated MP4)
  app.post('/api/assets/:assetId/process-video', async (req, res) => {
    try {
      const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(req.params.assetId) as MediaAsset | undefined;
      if (!asset) return res.status(404).json({ error: 'Video asset not found' });
      const job = await processVideoAsset(asset.mission_id, asset);
      res.json({ videoJob: job });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Video processing failed' });
    }
  });

  // Run full 6-Agent Pipeline + Resource Allocation (or full End-to-End Demo)
  app.post('/api/missions/:id/run-pipeline', async (req, res) => {
    try {
      const result = await runFullPipelineForMission(req.params.id);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Pipeline execution failed' });
    }
  });

  // Human commander confirmation of resource plan
  app.patch('/api/resources/:planId/confirm', (req, res) => {
    const schema = z.object({
      confirmation_status: z.enum(['approved', 'modified', 'rejected']),
      confirmed_by: z.string().min(2).max(80),
      notes: z.string().max(400).optional(),
      recommended_resources_json: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid confirmation payload' });

    const existing = db.prepare('SELECT * FROM resource_plans WHERE id = ?').get(req.params.planId);
    if (!existing) return res.status(404).json({ error: 'Resource plan not found' });

    const now = new Date().toISOString();
    if (parsed.data.recommended_resources_json) {
      db.prepare(
        `UPDATE resource_plans
         SET confirmation_status = ?, confirmed_by = ?, confirmed_at = ?, notes = ?, recommended_resources_json = ?
         WHERE id = ?`
      ).run(
        parsed.data.confirmation_status,
        parsed.data.confirmed_by,
        now,
        parsed.data.notes ?? null,
        parsed.data.recommended_resources_json,
        req.params.planId
      );
    } else {
      db.prepare(
        `UPDATE resource_plans
         SET confirmation_status = ?, confirmed_by = ?, confirmed_at = ?, notes = ?
         WHERE id = ?`
      ).run(
        parsed.data.confirmation_status,
        parsed.data.confirmed_by,
        now,
        parsed.data.notes ?? null,
        req.params.planId
      );
    }

    res.json({ plan: db.prepare('SELECT * FROM resource_plans WHERE id = ?').get(req.params.planId) });
  });

  // Georeferencing GCP Evaluation & Custom Pixel Projection Test
  app.post('/api/missions/:id/georef/evaluate-gcp', (req, res) => {
    const schema = z.object({
      asset_id: z.string(),
      gcp_name: z.string().min(2),
      pixel_u: z.number().min(0).max(1),
      pixel_v: z.number().min(0).max(1),
      expected_lat: z.number().min(-90).max(90),
      expected_lng: z.number().min(-180).max(180),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid GCP payload' });

    const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(parsed.data.asset_id) as MediaAsset | undefined;
    if (!asset) return res.status(404).json({ error: 'Asset not found' });

    const est = projectPixelToWGS84(parsed.data.pixel_u, parsed.data.pixel_v, asset);
    const errorM =
      est.lat !== null && est.lng !== null
        ? Number(haversineDistanceM(parsed.data.expected_lat, parsed.data.expected_lng, est.lat, est.lng).toFixed(2))
        : null;

    const gcpId = `gcp-${Date.now()}`;
    db.prepare(
      `INSERT INTO georef_gcp_evaluations (
        id, mission_id, gcp_name, pixel_u, pixel_v, expected_lat, expected_lng,
        estimated_lat, estimated_lng, error_m, meets_10m_target
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      gcpId,
      req.params.id,
      parsed.data.gcp_name,
      parsed.data.pixel_u,
      parsed.data.pixel_v,
      parsed.data.expected_lat,
      parsed.data.expected_lng,
      est.lat,
      est.lng,
      errorM,
      errorM !== null && errorM <= 10 ? 1 : 0
    );

    res.json({ gcp: db.prepare('SELECT * FROM georef_gcp_evaluations WHERE id = ?').get(gcpId) });
  });

  // Export GeoJSON
  app.get('/api/missions/:id/export/geojson', (req, res) => {
    const detections = db.prepare('SELECT * FROM detections WHERE mission_id = ?').all(req.params.id) as DetectionRecord[];
    const fc = detectionsToGeoJSON(detections);
    res.setHeader('Content-Type', 'application/geo+json');
    res.setHeader('Content-Disposition', `attachment; filename="vanguard-${req.params.id}-detections.geojson"`);
    res.send(JSON.stringify(fc, null, 2));
  });

  // Export CSV
  app.get('/api/missions/:id/export/csv', (req, res) => {
    const detections = db.prepare('SELECT * FROM detections WHERE mission_id = ?').all(req.params.id) as DetectionRecord[];
    const csv = detectionsToCSV(detections);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="vanguard-${req.params.id}-detections.csv"`);
    res.send(csv);
  });

  // Sample dataset downloads for testing uploads
  app.get('/api/samples/:kind', (req, res) => {
    const layers = getDemoGeoLayers();
    if (req.params.kind === 'roads.geojson') {
      res.setHeader('Content-Disposition', 'attachment; filename="sample_road_network.geojson"');
      return res.json(layers.roadNetwork);
    }
    if (req.params.kind === 'hospitals.geojson') {
      res.setHeader('Content-Disposition', 'attachment; filename="sample_hospitals.geojson"');
      return res.json(layers.hospitals);
    }
    if (req.params.kind === 'population.csv') {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="sample_population_zones.csv"');
      return res.send(
        'zone_name,population,latitude,longitude\nSector A Warehouse,2450,29.9482,-90.0715\nSector B Bridge Corridor,1320,29.9522,-90.0732\nSector C Harbor Lowlands,3180,29.9491,-90.0645\nSector D North Ridge,1640,29.9578,-90.0765'
      );
    }
    res.status(404).json({ error: 'Sample not found' });
  });

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VANGUARD EO command server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VANGUARD EO server:', err);
  process.exit(1);
});
