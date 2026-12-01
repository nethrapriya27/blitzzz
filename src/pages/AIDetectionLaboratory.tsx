import React, { useMemo, useState } from 'react';
import { Crosshair, Film, Play, Save, ScanSearch, Video } from 'lucide-react';
import {
  evaluateGcp,
  runAssetDetection,
  runVideoProcessing,
  updateAssetMetadata,
  type MissionStateBundle,
} from '../api';
import type { ObjectClass } from '../types';

interface Props {
  state: MissionStateBundle;
  onRefresh: () => Promise<void>;
}

const CLASS_COLORS: Record<ObjectClass, string> = {
  human: '#EF4444',
  vehicle: '#F59E0B',
  building: '#38BDF8',
  road: '#94A3B8',
  flood_region: '#06B6D4',
  damaged_infrastructure: '#F97316',
};

export default function AIDetectionLaboratory({ state, onRefresh }: Props) {
  const { mission, assets, detections, gcps, videoJobs } = state;

  const imageAssets = useMemo(
    () => assets.filter((a) => a.kind !== 'uav_video' && a.kind !== 'annotated_video'),
    [assets]
  );
  const videoAssets = useMemo(() => assets.filter((a) => a.kind === 'uav_video'), [assets]);

  const [activeTab, setActiveTab] = useState<'imagery' | 'video' | 'georef'>('imagery');
  const [selectedAssetId, setSelectedAssetId] = useState<string>(
    imageAssets.find((a) => a.kind === 'uav_image')?.id || imageAssets[0]?.id || ''
  );
  const [selectedVideoId, setSelectedVideoId] = useState<string>(videoAssets[0]?.id || '');
  const [detecting, setDetecting] = useState(false);
  const [processingVideo, setProcessingVideo] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedAsset = imageAssets.find((a) => a.id === selectedAssetId) || imageAssets[0];
  const assetDetections = detections.filter(
    (d) => d.asset_id === selectedAsset?.id && d.frame_index === 0
  );

  // Editable GNSS & Camera Intrinsics form
  const [metaForm, setMetaForm] = useState<Record<string, string>>({});
  const activeMeta = {
    gnss_lat: metaForm.gnss_lat ?? String(selectedAsset?.gnss_lat ?? ''),
    gnss_lng: metaForm.gnss_lng ?? String(selectedAsset?.gnss_lng ?? ''),
    altitude_m: metaForm.altitude_m ?? String(selectedAsset?.altitude_m ?? ''),
    yaw_deg: metaForm.yaw_deg ?? String(selectedAsset?.yaw_deg ?? ''),
    pitch_deg: metaForm.pitch_deg ?? String(selectedAsset?.pitch_deg ?? ''),
    roll_deg: metaForm.roll_deg ?? String(selectedAsset?.roll_deg ?? ''),
    focal_length_mm: metaForm.focal_length_mm ?? String(selectedAsset?.focal_length_mm ?? ''),
    sensor_width_mm: metaForm.sensor_width_mm ?? String(selectedAsset?.sensor_width_mm ?? ''),
    sensor_height_mm: metaForm.sensor_height_mm ?? String(selectedAsset?.sensor_height_mm ?? ''),
  };

  // GCP evaluator inputs
  const [gcpName, setGcpName] = useState('GCP-User-Test');
  const [gcpU, setGcpU] = useState('0.50');
  const [gcpV, setGcpV] = useState('0.50');
  const [gcpLat, setGcpLat] = useState(String(mission.center_lat));
  const [gcpLng, setGcpLng] = useState(String(mission.center_lng));

  const handleSelectAsset = (id: string) => {
    setSelectedAssetId(id);
    setMetaForm({});
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleRunDetection = async () => {
    if (!selectedAsset) return;
    setDetecting(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await runAssetDetection(selectedAsset.id);
      setStatusMsg(
        `Vision inference completed: ${res.detections.length} objects detected and projected through georeferencing engine.`
      );
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err.message || 'Detection failed');
    } finally {
      setDetecting(false);
    }
  };

  const handleSaveMetadata = async (clear = false) => {
    if (!selectedAsset) return;
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const payload = clear
        ? {
            gnss_lat: null,
            gnss_lng: null,
            altitude_m: null,
            yaw_deg: null,
            pitch_deg: null,
            roll_deg: null,
            focal_length_mm: null,
            sensor_width_mm: null,
            sensor_height_mm: null,
          }
        : {
            gnss_lat: activeMeta.gnss_lat ? Number(activeMeta.gnss_lat) : null,
            gnss_lng: activeMeta.gnss_lng ? Number(activeMeta.gnss_lng) : null,
            altitude_m: activeMeta.altitude_m ? Number(activeMeta.altitude_m) : null,
            yaw_deg: activeMeta.yaw_deg ? Number(activeMeta.yaw_deg) : null,
            pitch_deg: activeMeta.pitch_deg ? Number(activeMeta.pitch_deg) : null,
            roll_deg: activeMeta.roll_deg ? Number(activeMeta.roll_deg) : null,
            focal_length_mm: activeMeta.focal_length_mm ? Number(activeMeta.focal_length_mm) : null,
            sensor_width_mm: activeMeta.sensor_width_mm ? Number(activeMeta.sensor_width_mm) : null,
            sensor_height_mm: activeMeta.sensor_height_mm ? Number(activeMeta.sensor_height_mm) : null,
          };
      const res = await updateAssetMetadata(selectedAsset.id, payload);
      if (clear) {
        setMetaForm({
          gnss_lat: '',
          gnss_lng: '',
          altitude_m: '',
          yaw_deg: '',
          pitch_deg: '',
          roll_deg: '',
          focal_length_mm: '',
          sensor_width_mm: '',
          sensor_height_mm: '',
        });
      }
      setStatusMsg(
        res.metadata_valid
          ? `Metadata saved. Re-projected ${res.reprojected_count} detections to WGS84 coordinates.`
          : `Metadata incomplete (${res.missing.join(', ')}). Coordinates withheld — system refuses to fabricate coordinates.`
      );
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err.message || 'Metadata update failed');
    }
  };

  const handleProcessVideo = async () => {
    const vid = videoAssets.find((v) => v.id === selectedVideoId) || videoAssets[0];
    if (!vid) return;
    setProcessingVideo(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await runVideoProcessing(vid.id);
      setStatusMsg(
        `Video analytics complete: extracted ${res.videoJob.frames_extracted} frames, detected ${res.videoJob.total_detections} objects, and compiled annotated MP4.`
      );
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err.message || 'Video processing failed');
    } finally {
      setProcessingVideo(false);
    }
  };

  const handleAddGcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAsset) return;
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await evaluateGcp(mission.id, {
        asset_id: selectedAsset.id,
        gcp_name: gcpName,
        pixel_u: Number(gcpU),
        pixel_v: Number(gcpV),
        expected_lat: Number(gcpLat),
        expected_lng: Number(gcpLng),
      });
      setStatusMsg(
        `GCP "${res.gcp.gcp_name}" evaluated: positional error ${res.gcp.error_m ?? 'N/A'} m (${
          res.gcp.meets_10m_target ? 'within 10m target' : 'exceeds 10m target'
        }).`
      );
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err.message || 'GCP evaluation failed');
    }
  };

  const gcpErrors = gcps.map((g) => g.error_m).filter((v): v is number => v !== null);
  const meanGcpError =
    gcpErrors.length > 0 ? gcpErrors.reduce((a, b) => a + b, 0) / gcpErrors.length : null;

  const latestVideoJob = videoJobs[0];
  const parsedVideoFrames: Array<{
    frame_index: number;
    timestamp_s: number;
    frame_url: string;
    detections_count: number;
    classes: Record<string, number>;
  }> = useMemo(() => {
    if (!latestVideoJob) return [];
    try {
      return JSON.parse(latestVideoJob.frames_json);
    } catch {
      return [];
    }
  }, [latestVideoJob]);

  return (
    <div className="space-y-5">
      {/* Header & Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B1120] px-5 py-3.5 rounded-lg">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">
            AI Detection Laboratory &amp; Georeferencing Engine
          </h1>
          <p className="text-xs text-slate-400">
            Multimodal object detection, projective camera-to-WGS84 georeferencing, 10m accuracy evaluation, and UAV video frame analytics.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#060A13] border border-slate-800 rounded-md">
          <button
            type="button"
            onClick={() => setActiveTab('imagery')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'imagery'
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Image Detection Canvas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('video')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'video'
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Video Analytics ({videoAssets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('georef')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'georef'
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Georeferencing &amp; 10m Accuracy
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 px-4 py-2.5 rounded text-xs">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="border border-red-500/40 bg-red-500/10 text-red-300 px-4 py-2.5 rounded text-xs">
          {errorMsg}
        </div>
      )}

      {/* TAB 1: IMAGE DETECTION CANVAS */}
      {activeTab === 'imagery' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Asset List + Run Detection */}
          <div className="lg:col-span-3 border border-slate-800 bg-[#0B1120] p-4 rounded-lg space-y-4">
            <div className="text-xs font-semibold text-slate-300">Select Imagery Asset</div>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {imageAssets.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => handleSelectAsset(a.id)}
                  className={`w-full text-left p-2.5 rounded border transition-colors ${
                    selectedAsset?.id === a.id
                      ? 'border-cyan-400 bg-cyan-500/10'
                      : 'border-slate-800 bg-[#060A13] hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-medium text-slate-100 truncate">{a.filename}</div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {a.kind.replace('_', ' ')} ·{' '}
                    {a.metadata_complete ? 'GNSS Ready' : 'No GNSS'}
                  </div>
                </button>
              ))}
            </div>

            {selectedAsset && (
              <button
                type="button"
                onClick={handleRunDetection}
                disabled={detecting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors"
              >
                <ScanSearch className="w-4 h-4" />
                <span>{detecting ? 'Running Gemini Vision...' : 'Run AI Object Detection'}</span>
              </button>
            )}

            {/* Object Class Counts for selected asset */}
            <div className="border-t border-slate-800 pt-3 space-y-1.5 text-xs">
              <div className="text-slate-400 font-medium mb-1">
                Object Counts ({assetDetections.length} total)
              </div>
              {(['human', 'vehicle', 'building', 'road', 'flood_region', 'damaged_infrastructure'] as ObjectClass[]).map(
                (cls) => {
                  const cnt = assetDetections.filter((d) => d.object_class === cls).length;
                  return (
                    <div key={cls} className="flex justify-between font-mono">
                      <span className="text-slate-300 flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-xs inline-block"
                          style={{ backgroundColor: CLASS_COLORS[cls] }}
                        />
                        {cls}
                      </span>
                      <span className="text-slate-100">{cnt}</span>
                    </div>
                  );
                }
              )}
            </div>
          </div>

          {/* Interactive Bounding Box Canvas */}
          <div className="lg:col-span-9 border border-slate-800 bg-[#0B1120] p-4 rounded-lg space-y-4">
            {selectedAsset ? (
              <>
                <div className="relative w-full rounded overflow-hidden border border-slate-800 bg-[#060A13]">
                  <img
                    src={selectedAsset.url}
                    alt={selectedAsset.filename}
                    referrerPolicy="no-referrer"
                    className="w-full h-auto block select-none"
                  />
                  {/* Bounding box overlays */}
                  <div className="absolute inset-0 pointer-events-none">
                    {assetDetections.map((det) => {
                      const color = CLASS_COLORS[det.object_class] || '#22D3EE';
                      return (
                        <div
                          key={det.id}
                          style={{
                            left: `${det.bbox_x * 100}%`,
                            top: `${det.bbox_y * 100}%`,
                            width: `${det.bbox_w * 100}%`,
                            height: `${det.bbox_h * 100}%`,
                            borderColor: color,
                          }}
                          className="absolute border-2 bg-black/10"
                        >
                          <div
                            style={{ backgroundColor: color }}
                            className="inline-block px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-950 whitespace-nowrap -translate-y-full"
                          >
                            {det.object_class} {(det.confidence * 100).toFixed(0)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Detection Records Table */}
                <div className="overflow-x-auto border-t border-slate-800 pt-3">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-3 font-medium">Class</th>
                        <th className="py-2 pr-3 font-medium">Label</th>
                        <th className="py-2 pr-3 font-medium">Confidence</th>
                        <th className="py-2 pr-3 font-medium">Georeferenced Coordinates</th>
                        <th className="py-2 font-medium text-right">Error Est.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono">
                      {assetDetections.map((det) => (
                        <tr key={det.id} className="hover:bg-slate-900/50">
                          <td className="py-2 pr-3" style={{ color: CLASS_COLORS[det.object_class] }}>
                            {det.object_class}
                          </td>
                          <td className="py-2 pr-3 font-sans text-slate-200">{det.label}</td>
                          <td className="py-2 pr-3 text-slate-100">
                            {(det.confidence * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 pr-3">
                            {det.georef_status === 'georeferenced' && det.lat !== null ? (
                              <span className="text-emerald-400">
                                {det.lat.toFixed(6)}, {det.lng?.toFixed(6)}
                              </span>
                            ) : (
                              <span className="text-amber-400">
                                Unavailable ({det.georef_reason || 'incomplete metadata'})
                              </span>
                            )}
                          </td>
                          <td className="py-2 text-right text-slate-400">
                            {det.georef_error_estimate_m !== null
                              ? `±${det.georef_error_estimate_m} m`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-400 py-12 text-center">
                No image assets available. Upload UAV or satellite imagery in Mission Control.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: VIDEO ANALYTICS */}
      {activeTab === 'video' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-4">
            <div className="flex items-center gap-2">
              <Video className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-slate-100">UAV Video Feed Selection</h2>
            </div>

            {videoAssets.length === 0 ? (
              <p className="text-xs text-slate-400">
                No UAV video uploaded yet. Upload an `.mp4` or `.mov` file in Mission Control.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  {videoAssets.map((va) => (
                    <button
                      key={va.id}
                      type="button"
                      onClick={() => setSelectedVideoId(va.id)}
                      className={`w-full text-left p-3 rounded border text-xs ${
                        (selectedVideoId || videoAssets[0]?.id) === va.id
                          ? 'border-cyan-400 bg-cyan-500/10'
                          : 'border-slate-800 bg-[#060A13]'
                      }`}
                    >
                      <div className="font-medium text-slate-100">{va.filename}</div>
                      <div className="font-mono text-slate-400 mt-0.5">
                        {va.metadata_complete ? 'GNSS Tagged' : 'No GNSS'}
                      </div>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleProcessVideo}
                  disabled={processingVideo}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
                >
                  <Film className="w-4 h-4" />
                  <span>
                    {processingVideo
                      ? 'Extracting Frames & Generating Annotated MP4...'
                      : 'Extract Frames & Annotate Video'}
                  </span>
                </button>
              </>
            )}

            {latestVideoJob && (
              <div className="border-t border-slate-800 pt-3 space-y-1.5 text-xs font-mono">
                <div className="text-slate-400 font-sans font-semibold">Latest Video Job Metrics</div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Duration / FPS</span>
                  <span className="text-slate-100">
                    {latestVideoJob.duration_s}s · {latestVideoJob.fps} fps
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Keyframes Analyzed</span>
                  <span className="text-slate-100">{latestVideoJob.frames_extracted}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Total Frame Detections</span>
                  <span className="text-cyan-400">{latestVideoJob.total_detections}</span>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-8 border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="text-xs font-mono text-slate-400 mb-2">Source UAV Video Stream</div>
                {videoAssets[0] && (
                  <video
                    src={(videoAssets.find((v) => v.id === selectedVideoId) || videoAssets[0]).url}
                    controls
                    className="w-full rounded border border-slate-800 bg-black aspect-video"
                  />
                )}
              </div>
              <div>
                <div className="text-xs font-mono text-cyan-400 mb-2">
                  AI Annotated Video Output (FFmpeg Burn-In)
                </div>
                {latestVideoJob?.annotated_video_url ? (
                  <div className="space-y-2">
                    <video
                      src={latestVideoJob.annotated_video_url}
                      controls
                      className="w-full rounded border border-cyan-500/40 bg-black aspect-video"
                    />
                    <a
                      href={latestVideoJob.annotated_video_url}
                      download
                      className="inline-flex items-center gap-1.5 text-xs text-cyan-400 hover:underline font-mono"
                    >
                      Download Annotated MP4
                    </a>
                  </div>
                ) : (
                  <div className="aspect-video rounded border border-dashed border-slate-700 bg-[#060A13] flex items-center justify-center text-xs text-slate-400 p-4 text-center">
                    Click &ldquo;Extract Frames &amp; Annotate Video&rdquo; to extract keyframes with FFmpeg, run Vision detections, and render an annotated MP4.
                  </div>
                )}
              </div>
            </div>

            {parsedVideoFrames.length > 0 && (
              <div className="border-t border-slate-800 pt-4">
                <h3 className="text-sm font-semibold text-slate-200 mb-3">
                  Extracted Timestamped Keyframes
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {parsedVideoFrames.map((fr) => (
                    <div
                      key={fr.frame_index}
                      className="border border-slate-800 bg-[#060A13] rounded overflow-hidden"
                    >
                      <img
                        src={fr.frame_url}
                        alt={`Frame ${fr.frame_index}`}
                        referrerPolicy="no-referrer"
                        className="w-full aspect-video object-cover"
                      />
                      <div className="p-2 text-[11px] font-mono">
                        <div className="text-cyan-400">
                          Frame #{fr.frame_index + 1} · T+{fr.timestamp_s.toFixed(1)}s
                        </div>
                        <div className="text-slate-300 mt-0.5">{fr.detections_count} detections</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: GEOREFERENCING ENGINE & 10M ACCURACY */}
      {activeTab === 'georef' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Camera Intrinsics & GNSS Metadata Editor */}
          <div className="lg:col-span-5 border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crosshair className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Camera &amp; GNSS Metadata ({selectedAsset?.filename})
                </h2>
              </div>
            </div>

            <p className="text-xs text-slate-400">
              Coordinates are computed via projective pinhole ray-ground intersection. Clearing required metadata withholds coordinates rather than fabricating values.
            </p>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              {[
                ['gnss_lat', 'GNSS Lat'],
                ['gnss_lng', 'GNSS Lng'],
                ['altitude_m', 'Altitude (m)'],
                ['yaw_deg', 'Yaw (°)'],
                ['pitch_deg', 'Pitch (°)'],
                ['roll_deg', 'Roll (°)'],
                ['focal_length_mm', 'Focal (mm)'],
                ['sensor_width_mm', 'Sensor W (mm)'],
                ['sensor_height_mm', 'Sensor H (mm)'],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="block text-[11px] text-slate-400 mb-1">{label}</label>
                  <input
                    type="text"
                    value={activeMeta[key as keyof typeof activeMeta]}
                    onChange={(e) => setMetaForm((p) => ({ ...p, [key]: e.target.value }))}
                    className="w-full px-2.5 py-1.5 font-mono text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleSaveMetadata(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400"
              >
                <Save className="w-3.5 h-3.5" />
                Save &amp; Re-Project Detections
              </button>
              <button
                type="button"
                onClick={() => handleSaveMetadata(true)}
                className="px-3 py-2 text-xs rounded border border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
              >
                Clear Metadata (Verify Non-Fabrication)
              </button>
            </div>
          </div>

          {/* Ground Control Point Accuracy Evaluator */}
          <div className="lg:col-span-7 border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Ground Control Point (GCP) Accuracy Evaluation
                </h2>
                <p className="text-xs text-slate-400">
                  Evaluates projective WGS84 accuracy against the 10.0m mean positional error benchmark.
                </p>
              </div>
              <div className="text-right font-mono">
                <div className="text-xs text-slate-400">Mean Positional Error</div>
                <div
                  className={`text-xl font-bold ${
                    meanGcpError !== null && meanGcpError <= 10
                      ? 'text-emerald-400'
                      : 'text-orange-400'
                  }`}
                >
                  {meanGcpError !== null ? `${meanGcpError.toFixed(2)} m` : 'N/A'}
                  <span className="text-xs text-slate-400 ml-1">/ 10.0m target</span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-3 font-medium">GCP Reference</th>
                    <th className="py-2 pr-3 font-medium">Pixel (u, v)</th>
                    <th className="py-2 pr-3 font-medium">Ground Truth</th>
                    <th className="py-2 pr-3 font-medium">Projected WGS84</th>
                    <th className="py-2 font-medium text-right">Error (m)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {gcps.map((g) => (
                    <tr key={g.id}>
                      <td className="py-2 pr-3 font-sans text-slate-200">{g.gcp_name}</td>
                      <td className="py-2 pr-3 text-slate-400">
                        ({g.pixel_u.toFixed(2)}, {g.pixel_v.toFixed(2)})
                      </td>
                      <td className="py-2 pr-3 text-slate-300">
                        {g.expected_lat.toFixed(6)}, {g.expected_lng.toFixed(6)}
                      </td>
                      <td className="py-2 pr-3 text-cyan-400">
                        {g.estimated_lat !== null
                          ? `${g.estimated_lat.toFixed(6)}, ${g.estimated_lng?.toFixed(6)}`
                          : 'Insufficient Metadata'}
                      </td>
                      <td
                        className={`py-2 text-right font-semibold ${
                          g.error_m !== null && g.error_m <= 10
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }`}
                      >
                        {g.error_m !== null ? `${g.error_m.toFixed(2)} m` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Add Custom GCP Test */}
            <form
              onSubmit={handleAddGcp}
              className="border-t border-slate-800 pt-4 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end"
            >
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">GCP Label</label>
                <input
                  type="text"
                  required
                  value={gcpName}
                  onChange={(e) => setGcpName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">u [0..1]</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="1"
                  value={gcpU}
                  onChange={(e) => setGcpU(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">v [0..1]</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="1"
                  value={gcpV}
                  onChange={(e) => setGcpV(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">True Lat</label>
                <input
                  type="number"
                  step="0.000001"
                  value={gcpLat}
                  onChange={(e) => setGcpLat(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                />
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="block text-[11px] text-slate-400 mb-1">True Lng</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={gcpLng}
                    onChange={(e) => setGcpLng(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono rounded bg-[#060A13] border border-slate-700 text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-slate-800 text-cyan-300 border border-slate-700 hover:bg-slate-700 self-end whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
