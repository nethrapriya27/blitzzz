import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type { DetectionRecord } from '../src/types.ts';

const execFileAsync = promisify(execFile);

export interface ExtractedFrame {
  frameIndex: number;
  timestampS: number;
  filePath: string;
  publicUrl: string;
}

export async function probeVideoDuration(videoPath: string): Promise<{ durationS: number; fps: number }> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=r_frame_rate,duration:format=duration',
      '-of',
      'json',
      videoPath,
    ]);
    const parsed = JSON.parse(stdout);
    const stream = parsed.streams?.[0] ?? {};
    const dur = Number(stream.duration ?? parsed.format?.duration ?? 6);
    const rateParts = String(stream.r_frame_rate ?? '24/1').split('/');
    const fps =
      rateParts.length === 2 && Number(rateParts[1]) > 0
        ? Number(rateParts[0]) / Number(rateParts[1])
        : 24;
    return {
      durationS: Number.isFinite(dur) && dur > 0 ? Number(dur.toFixed(2)) : 6,
      fps: Number.isFinite(fps) && fps > 0 ? Number(fps.toFixed(2)) : 24,
    };
  } catch {
    return { durationS: 6, fps: 24 };
  }
}

export async function extractKeyframes(
  videoPath: string,
  jobId: string,
  maxFrames = 6
): Promise<ExtractedFrame[]> {
  const framesDir = path.resolve(process.cwd(), 'data', 'video_frames', jobId);
  fs.mkdirSync(framesDir, { recursive: true });

  const { durationS } = await probeVideoDuration(videoPath);
  const interval = Math.max(0.5, durationS / maxFrames);
  const targetFps = 1 / interval;

  const pattern = path.join(framesDir, 'frame_%03d.jpg');
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    videoPath,
    '-vf',
    `fps=${targetFps.toFixed(4)},scale=1280:-2`,
    '-frames:v',
    String(maxFrames),
    '-q:v',
    '3',
    pattern,
  ]);

  const files = fs
    .readdirSync(framesDir)
    .filter((f) => f.endsWith('.jpg'))
    .sort();

  return files.map((file, idx) => ({
    frameIndex: idx,
    timestampS: Number((idx * interval).toFixed(2)),
    filePath: path.join(framesDir, file),
    publicUrl: `/api/media/frames/${jobId}/${file}`,
  }));
}

function classColorHex(objClass: string): string {
  switch (objClass) {
    case 'human':
      return '0xEF4444';
    case 'damaged_infrastructure':
      return '0xF97316';
    case 'flood_region':
      return '0x06B6D4';
    case 'vehicle':
      return '0xF59E0B';
    case 'building':
      return '0x38BDF8';
    default:
      return '0x22D3EE';
  }
}

export async function renderAnnotatedVideo(
  frames: ExtractedFrame[],
  detectionsByFrame: Map<number, DetectionRecord[]>,
  jobId: string
): Promise<string> {
  const outDir = path.resolve(process.cwd(), 'data', 'annotated_videos');
  fs.mkdirSync(outDir, { recursive: true });
  const annotatedFramesDir = path.resolve(process.cwd(), 'data', 'video_frames', `${jobId}_annotated`);
  fs.mkdirSync(annotatedFramesDir, { recursive: true });

  const width = 1280;
  const height = 720;

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const dets = detectionsByFrame.get(frame.frameIndex) ?? [];
    const filters: string[] = [`scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#060A13`];

    for (const d of dets.slice(0, 12)) {
      const x = Math.max(0, Math.round(d.bbox_x * width));
      const y = Math.max(0, Math.round(d.bbox_y * height));
      const w = Math.max(16, Math.min(width - x, Math.round(d.bbox_w * width)));
      const h = Math.max(16, Math.min(height - y, Math.round(d.bbox_h * height)));
      const color = classColorHex(d.object_class);
      filters.push(`drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${color}@0.92:t=3`);
      const safeText = `${d.object_class} ${(d.confidence * 100).toFixed(0)}%`.replace(/[:'\\]/g, '');
      const textY = Math.max(8, y - 20);
      filters.push(
        `drawtext=text='${safeText}':x=${x}:y=${textY}:fontsize=16:fontcolor=white:box=1:boxcolor=${color}@0.85:boxborderw=4`
      );
    }

    const hudText = `VANGUARD EO // T+${frame.timestampS.toFixed(1)}s // DETECTIONS ${dets.length}`.replace(/[:'\\]/g, ' ');
    filters.push(
      `drawtext=text='${hudText}':x=20:y=20:fontsize=18:fontcolor=0x22D3EE:box=1:boxcolor=0x060A13@0.8:boxborderw=6`
    );

    const outFramePath = path.join(annotatedFramesDir, `ann_${String(i + 1).padStart(3, '0')}.jpg`);
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      frame.filePath,
      '-vf',
      filters.join(','),
      '-q:v',
      '3',
      outFramePath,
    ]);
  }

  const outMp4Path = path.join(outDir, `annotated_${jobId}.mp4`);
  await execFileAsync('ffmpeg', [
    '-y',
    '-framerate',
    '1.5',
    '-i',
    path.join(annotatedFramesDir, 'ann_%03d.jpg'),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-r',
    '24',
    '-movflags',
    '+faststart',
    outMp4Path,
  ]);

  return `/api/media/annotated/annotated_${jobId}.mp4`;
}

export async function ensureDemoVideoExists(
  imagePaths: string[],
  outputFilename = 'demo_uav_flood_flyover.mp4'
): Promise<string> {
  const demoDir = path.resolve(process.cwd(), 'data', 'demo');
  fs.mkdirSync(demoDir, { recursive: true });
  const outPath = path.join(demoDir, outputFilename);

  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
    return outPath;
  }

  const validImgs = imagePaths.filter((p) => fs.existsSync(p));
  if (validImgs.length === 0) {
    throw new Error('No source images available to synthesize demo UAV flyover video.');
  }

  // Create smooth pan/zoom segments from our UAV aerial images and concatenate them
  const segmentPaths: string[] = [];
  for (let i = 0; i < validImgs.length; i++) {
    const segPath = path.join(demoDir, `seg_${i}.mp4`);
    await execFileAsync('ffmpeg', [
      '-y',
      '-loop',
      '1',
      '-i',
      validImgs[i],
      '-vf',
      `scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,zoompan=z='min(zoom+0.0015,1.18)':d=60:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1280x720`,
      '-t',
      '2.5',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '24',
      segPath,
    ]);
    segmentPaths.push(segPath);
  }

  const concatListPath = path.join(demoDir, 'concat.txt');
  fs.writeFileSync(
    concatListPath,
    segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  );

  await execFileAsync('ffmpeg', [
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatListPath,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outPath,
  ]);

  return outPath;
}
