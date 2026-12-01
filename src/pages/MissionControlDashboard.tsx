import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  MapPin,
  Play,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { createMission, uploadMissionFile, type MissionStateBundle } from '../api';
import { SeverityIndicator } from '../components/SeverityText';
import type { DisasterType, Mission } from '../types';

interface Props {
  state: MissionStateBundle;
  pipelineRunning: boolean;
  pipelineStageIdx: number;
  onRunPipeline: () => void;
  onRefresh: () => Promise<void>;
  onMissionCreated: (mission: Mission) => Promise<void>;
  onNavigate: (page: string) => void;
}

const PIPELINE_STEPS = [
  'Upload & Ingest',
  'Object Detection',
  'Damage Assessment',
  'Georeferencing',
  'Risk Prioritisation',
  'Agent Collaboration',
  'Resource Planning',
  'Map Visualisation',
  'Report Generation',
];

export default function MissionControlDashboard({
  state,
  pipelineRunning,
  pipelineStageIdx,
  onRunPipeline,
  onRefresh,
  onMissionCreated,
  onNavigate,
}: Props) {
  const { mission, assets, detections, damages, gcps, latestRun, resourcePlans } = state;

  const [uploadKind, setUploadKind] = useState<string>('uav_image');
  const [layerType, setLayerType] = useState<string>('road_network');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [gnssLat, setGnssLat] = useState('29.9482');
  const [gnssLng, setGnssLng] = useState('-90.0715');
  const [altitudeM, setAltitudeM] = useState('120');
  const [yawDeg, setYawDeg] = useState('15');
  const [pitchDeg, setPitchDeg] = useState('-45');
  const [rollDeg, setRollDeg] = useState('0');
  const [focalMm, setFocalMm] = useState('24');
  const [sensorW, setSensorW] = useState('23.5');
  const [sensorH, setSensorH] = useState('15.6');
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const [showNewMission, setShowNewMission] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<DisasterType>('Flood');
  const [newRegion, setNewRegion] = useState('');
  const [newLat, setNewLat] = useState('29.9511');
  const [newLng, setNewLng] = useState('-90.0715');

  const georefCount = detections.filter((d) => d.georef_status === 'georeferenced').length;
  const gcpErrors = gcps.map((g) => g.error_m).filter((v): v is number => v !== null);
  const meanPosError =
    gcpErrors.length > 0
      ? (gcpErrors.reduce((a, b) => a + b, 0) / gcpErrors.length).toFixed(2)
      : 'N/A';

  const criticalCount = damages.filter((d) => d.severity_level >= 4).length;

  const classDistribution = [
    { name: 'Humans', count: detections.filter((d) => d.object_class === 'human').length, fill: '#EF4444' },
    { name: 'Vehicles', count: detections.filter((d) => d.object_class === 'vehicle').length, fill: '#F59E0B' },
    { name: 'Buildings', count: detections.filter((d) => d.object_class === 'building').length, fill: '#38BDF8' },
    { name: 'Roads', count: detections.filter((d) => d.object_class === 'road').length, fill: '#94A3B8' },
    { name: 'Flood Regions', count: detections.filter((d) => d.object_class === 'flood_region').length, fill: '#06B6D4' },
    {
      name: 'Damaged Infra',
      count: detections.filter((d) => d.object_class === 'damaged_infrastructure').length,
      fill: '#F97316',
    },
  ];

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploading(true);
    setUploadMsg(null);
    setUploadErr(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('kind', uploadKind);
      fd.append('layer_type', layerType);
      if (gnssLat) fd.append('gnss_lat', gnssLat);
      if (gnssLng) fd.append('gnss_lng', gnssLng);
      if (altitudeM) fd.append('altitude_m', altitudeM);
      if (yawDeg) fd.append('yaw_deg', yawDeg);
      if (pitchDeg) fd.append('pitch_deg', pitchDeg);
      if (rollDeg) fd.append('roll_deg', rollDeg);
      if (focalMm) fd.append('focal_length_mm', focalMm);
      if (sensorW) fd.append('sensor_width_mm', sensorW);
      if (sensorH) fd.append('sensor_height_mm', sensorH);

      const res = await uploadMissionFile(mission.id, fd);
      setUploadMsg(
        res.kind === 'geo_layer'
          ? `GIS layer "${selectedFile.name}" ingested into mission.`
          : `Media asset "${selectedFile.name}" ingested (${
              res.metadata_missing?.length
                ? `incomplete metadata: ${res.metadata_missing.join(', ')}`
                : 'full GNSS & camera intrinsics attached'
            }).`
      );
      setSelectedFile(null);
      await onRefresh();
    } catch (err: any) {
      setUploadErr(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newRegion.trim()) return;
    const m = await createMission({
      name: newName.trim(),
      disaster_type: newType,
      region_name: newRegion.trim(),
      center_lat: Number(newLat) || 29.9511,
      center_lng: Number(newLng) || -90.0715,
      seed_gis_layers: true,
    });
    setShowNewMission(false);
    setNewName('');
    setNewRegion('');
    await onMissionCreated(m);
  };

  return (
    <div className="space-y-6">
      {/* Operational Context Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B1120] px-5 py-4 rounded-lg">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-cyan-400">
            <span>{mission.disaster_type}</span>
            <span aria-hidden="true">·</span>
            <span>{mission.region_name}</span>
            <span aria-hidden="true">·</span>
            <span>
              {mission.center_lat.toFixed(4)}° N, {mission.center_lng.toFixed(4)}° E
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">{mission.name}</h1>
          {mission.is_demo === 1 && (
            <p className="text-xs text-amber-300/90 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Demonstration Mode Active: Sample Coastal River Delta Flood dataset for training &amp; validation — not a live satellite feed.
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowNewMission((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-4 h-4 text-cyan-400" />
            <span>New Mission</span>
          </button>
          <button
            type="button"
            onClick={onRunPipeline}
            disabled={pipelineRunning}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            <span>
              {pipelineRunning ? 'Executing AI & Multi-Agent Pipeline...' : 'Run End-to-End Flood Pipeline'}
            </span>
          </button>
        </div>
      </div>

      {/* Optional New Mission Creation Form */}
      {showNewMission && (
        <form
          onSubmit={handleCreateMission}
          className="border border-cyan-500/40 bg-[#0D1526] p-5 rounded-lg grid grid-cols-1 md:grid-cols-6 gap-4 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Mission Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Cyclone Sector 7 Assessment"
              className="w-full px-3 py-2 text-sm rounded bg-[#060A13] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Disaster Type</label>
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as DisasterType)}
              className="w-full px-3 py-2 text-sm rounded bg-[#060A13] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              <option value="Flood">Flood</option>
              <option value="Earthquake">Earthquake</option>
              <option value="Cyclone">Cyclone</option>
              <option value="Infrastructure Damage">Infrastructure Damage</option>
              <option value="Multi-Hazard">Multi-Hazard</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Region</label>
            <input
              type="text"
              required
              value={newRegion}
              onChange={(e) => setNewRegion(e.target.value)}
              placeholder="Coastal Basin"
              className="w-full px-3 py-2 text-sm rounded bg-[#060A13] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-400"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Lat</label>
              <input
                type="number"
                step="0.0001"
                value={newLat}
                onChange={(e) => setNewLat(e.target.value)}
                className="w-full px-2 py-2 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Lng</label>
              <input
                type="number"
                step="0.0001"
                value={newLng}
                onChange={(e) => setNewLng(e.target.value)}
                className="w-full px-2 py-2 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setShowNewMission(false)}
              className="px-3 py-2 text-xs rounded border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* 9-Stage End-to-End Pipeline Flow Bar */}
      <div className="border border-slate-800 bg-[#0B1120] p-4 rounded-lg">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-200">End-to-End Disaster Intelligence Workflow</h2>
          <span className="text-xs font-mono text-slate-400">
            {pipelineRunning
              ? `Processing Stage ${pipelineStageIdx + 1} of ${PIPELINE_STEPS.length}`
              : latestRun
              ? `Last Pipeline Run: ${new Date(latestRun.run_timestamp).toLocaleTimeString()}`
              : 'Ready for Execution'}
          </span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
          {PIPELINE_STEPS.map((step, idx) => {
            const isActive = pipelineRunning && idx === pipelineStageIdx;
            const isDone = pipelineRunning
              ? idx < pipelineStageIdx
              : Boolean(latestRun) || (idx <= 3 && detections.length > 0);
            return (
              <div
                key={step}
                className={`px-2.5 py-2 rounded border text-xs transition-colors ${
                  isActive
                    ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                    : isDone
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-800 bg-[#060A13] text-slate-400'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[10px] mb-0.5">
                  <span>0{idx + 1}</span>
                  {isActive ? (
                    <Activity className="w-3 h-3 animate-spin text-cyan-400" />
                  ) : isDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  ) : null}
                </div>
                <div className="font-medium truncate">{step}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="border border-slate-800 bg-[#0B1120] p-4 rounded-lg">
          <div className="text-xs text-slate-400 mb-1">AI Object Detections</div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-mono font-bold text-slate-100 tabular-nums">
              {detections.length}
            </span>
            <span className="text-xs font-mono text-cyan-400">
              {georefCount} georeferenced
            </span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5 font-mono">
            {assets.length} media assets ingested
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0B1120] p-4 rounded-lg">
          <div className="text-xs text-slate-400 mb-1">Severe &amp; Destroyed Zones</div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-mono font-bold text-orange-400 tabular-nums">
              {criticalCount}
            </span>
            <span className="text-xs font-mono text-slate-400">
              of {damages.length} assessed sectors
            </span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5 font-mono">
            {damages.filter((d) => d.source === 'human_verified').length} human-verified
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0B1120] p-4 rounded-lg">
          <div className="text-xs text-slate-400 mb-1">Georeferencing Mean Error</div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-mono font-bold text-emerald-400 tabular-nums">
              {meanPosError}
            </span>
            <span className="text-xs font-mono text-slate-400">m vs 10.0m target</span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5 font-mono">
            {gcps.length} Ground Control Points evaluated
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0B1120] p-4 rounded-lg">
          <div className="text-xs text-slate-400 mb-1">Response Priority Zones</div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-mono font-bold text-red-400 tabular-nums">
              {resourcePlans.filter((p) => p.priority_level === 'CRITICAL').length}
            </span>
            <span className="text-xs font-mono text-slate-400">
              critical · {resourcePlans.length} total plans
            </span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5 font-mono">
            {resourcePlans.filter((p) => p.confirmation_status === 'approved').length} commander-approved
          </div>
        </div>
      </div>

      {/* Main Split: Multimodal Ingestion + Detection Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Multimodal Data Collection & Ingestion */}
        <div className="lg:col-span-5 border border-slate-800 bg-[#0B1120] p-5 rounded-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-100">
                Multimodal Data Collection
              </h2>
              <span className="text-xs font-mono text-slate-400">Imagery · Video · GIS · CSV</span>
            </div>

            <form onSubmit={handleUploadSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Input Category</label>
                  <select
                    value={uploadKind}
                    onChange={(e) => setUploadKind(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
                  >
                    <option value="uav_image">UAV / Drone Image</option>
                    <option value="satellite_before">Satellite (Pre-Disaster)</option>
                    <option value="satellite_after">Satellite (Post-Disaster)</option>
                    <option value="uav_video">UAV / Drone Video (MP4/MOV)</option>
                    <option value="gis_file">GIS GeoJSON / CSV Data</option>
                  </select>
                </div>

                {uploadKind === 'gis_file' ? (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">GIS / CSV Layer Role</label>
                    <select
                      value={layerType}
                      onChange={(e) => setLayerType(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
                    >
                      <option value="road_network">Road Network (GeoJSON)</option>
                      <option value="hospital">Hospitals &amp; Clinics</option>
                      <option value="shelter">Emergency Shelters</option>
                      <option value="population_zone">Population Zones (CSV/GeoJSON)</option>
                      <option value="rescue_resource">Rescue Resources</option>
                      <option value="flood_extent">Flood Extent Polygon</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">File (.jpg, .png, .mp4)</label>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.mp4,.mov,.webm,.csv,.geojson,.json"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                      className="w-full text-xs text-slate-300 file:mr-2 file:py-1.5 file:px-2.5 file:rounded file:border-0 file:text-xs file:bg-slate-800 file:text-cyan-300 hover:file:bg-slate-700"
                    />
                  </div>
                )}
              </div>

              {uploadKind === 'gis_file' && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Select GeoJSON or CSV File</label>
                  <input
                    type="file"
                    accept=".csv,.geojson,.json"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                    className="w-full text-xs text-slate-300 file:mr-2 file:py-1.5 file:px-2.5 file:rounded file:border-0 file:text-xs file:bg-slate-800 file:text-cyan-300 hover:file:bg-slate-700"
                  />
                </div>
              )}

              {uploadKind !== 'gis_file' && (
                <div className="border-t border-slate-800 pt-3">
                  <div className="text-xs text-slate-400 mb-2">
                    GNSS &amp; Camera Intrinsics (leave blank to test unreferenced detection handling)
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500">GNSS Lat</label>
                      <input
                        type="text"
                        value={gnssLat}
                        onChange={(e) => setGnssLat(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">GNSS Lng</label>
                      <input
                        type="text"
                        value={gnssLng}
                        onChange={(e) => setGnssLng(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Altitude (m)</label>
                      <input
                        type="text"
                        value={altitudeM}
                        onChange={(e) => setAltitudeM(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Yaw (°)</label>
                      <input
                        type="text"
                        value={yawDeg}
                        onChange={(e) => setYawDeg(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Pitch (°)</label>
                      <input
                        type="text"
                        value={pitchDeg}
                        onChange={(e) => setPitchDeg(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Roll (°)</label>
                      <input
                        type="text"
                        value={rollDeg}
                        onChange={(e) => setRollDeg(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Focal (mm)</label>
                      <input
                        type="text"
                        value={focalMm}
                        onChange={(e) => setFocalMm(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Sensor W</label>
                      <input
                        type="text"
                        value={sensorW}
                        onChange={(e) => setSensorW(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Sensor H</label>
                      <input
                        type="text"
                        value={sensorH}
                        onChange={(e) => setSensorH(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={!selectedFile || uploading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-800 text-cyan-300 border border-slate-700 hover:bg-slate-700 disabled:opacity-50 transition-colors"
              >
                <Upload className="w-4 h-4" />
                <span>{uploading ? 'Ingesting File...' : 'Upload to Mission Repository'}</span>
              </button>

              {uploadMsg && <p className="text-xs text-emerald-400">{uploadMsg}</p>}
              {uploadErr && <p className="text-xs text-red-400">{uploadErr}</p>}
            </form>
          </div>

          <div className="border-t border-slate-800 pt-3 mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>Sample GIS files:</span>
            <div className="flex items-center gap-3 font-mono">
              <a href="/api/samples/roads.geojson" className="text-cyan-400 hover:underline inline-flex items-center gap-1">
                <Download className="w-3 h-3" /> roads.geojson
              </a>
              <a href="/api/samples/hospitals.geojson" className="text-cyan-400 hover:underline inline-flex items-center gap-1">
                <Download className="w-3 h-3" /> hospitals.geojson
              </a>
              <a href="/api/samples/population.csv" className="text-cyan-400 hover:underline inline-flex items-center gap-1">
                <Download className="w-3 h-3" /> population.csv
              </a>
            </div>
          </div>
        </div>

        {/* Object Detection Class Breakdown Chart + Quick Sector Damage Table */}
        <div className="lg:col-span-7 border border-slate-800 bg-[#0B1120] p-5 rounded-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-100">
                Detected Objects Distribution
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('detection')}
                className="text-xs text-cyan-400 hover:underline whitespace-nowrap"
              >
                Open Detection Lab →
              </button>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={classDistribution} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={{ stroke: '#1E293B' }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={{ stroke: '#1E293B' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D1526',
                      borderColor: '#1E293B',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {classDistribution.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Sector Damage Summary Table */}
          <div className="mt-5 border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-slate-200">Priority Sector Assessments</h3>
              <button
                type="button"
                onClick={() => onNavigate('map')}
                className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline"
              >
                <MapPin className="w-3.5 h-3.5" /> View on Disaster Map
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-3 font-medium">Sector</th>
                    <th className="py-2 pr-3 font-medium">Category</th>
                    <th className="py-2 pr-3 font-medium">Severity</th>
                    <th className="py-2 font-medium text-right">Origin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {damages.slice(0, 5).map((dm) => (
                    <tr key={dm.id} className="hover:bg-slate-900/50">
                      <td className="py-2 pr-3 text-slate-200 font-medium">{dm.zone_name}</td>
                      <td className="py-2 pr-3 font-mono text-slate-400 capitalize">{dm.category}</td>
                      <td className="py-2 pr-3">
                        <SeverityIndicator level={dm.severity_level} />
                      </td>
                      <td className="py-2 text-right font-mono text-slate-300">
                        {dm.source === 'human_verified' ? 'Human Verified' : 'AI Prediction'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Ingested Imagery & Media Repository */}
      <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-100">
            Ingested Satellite &amp; UAV Assets ({assets.length})
          </h2>
          <span className="text-xs font-mono text-slate-400">
            Click an asset in Detection Lab or Damage Centre to run targeted inference
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {assets.map((asset) => (
            <div
              key={asset.id}
              className="border border-slate-800 bg-[#060A13] rounded-md overflow-hidden flex flex-col"
            >
              <div className="aspect-video bg-slate-900 relative overflow-hidden">
                {asset.kind === 'uav_video' ? (
                  <video
                    src={asset.url}
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={asset.url}
                    alt={asset.filename}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div className="p-3 space-y-1 text-xs flex-1 flex flex-col justify-between">
                <div>
                  <div className="font-medium text-slate-100 truncate">{asset.filename}</div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {asset.kind.replace('_', ' ')} · {new Date(asset.captured_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="pt-2 border-t border-slate-800/80 font-mono text-[11px]">
                  {asset.metadata_complete ? (
                    <span className="text-emerald-400">
                      GNSS {asset.gnss_lat?.toFixed(4)}, {asset.gnss_lng?.toFixed(4)}
                    </span>
                  ) : (
                    <span className="text-amber-400">Metadata Incomplete</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
