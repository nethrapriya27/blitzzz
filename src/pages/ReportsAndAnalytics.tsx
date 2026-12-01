import React from 'react';
import { jsPDF } from 'jspdf';
import { Download, FileJson, FileSpreadsheet, FileText } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MissionStateBundle } from '../api';
import { DAMAGE_LABELS } from '../types';

interface Props {
  state: MissionStateBundle;
}

export default function ReportsAndAnalytics({ state }: Props) {
  const { mission, detections, damages, gcps, resourcePlans, latestRun } = state;

  const georefDetections = detections.filter(
    (d) => d.georef_status === 'georeferenced' && d.lat !== null && d.lng !== null
  );
  const gcpErrors = gcps.map((g) => g.error_m).filter((v): v is number => v !== null);
  const meanGcpError =
    gcpErrors.length > 0
      ? Number((gcpErrors.reduce((a, b) => a + b, 0) / gcpErrors.length).toFixed(2))
      : null;

  const severityChartData = [1, 2, 3, 4, 5].map((lvl) => ({
    severity: `L${lvl} ${DAMAGE_LABELS[lvl as 1 | 2 | 3 | 4 | 5].split(' ')[0]}`,
    ai: damages.filter((d) => d.severity_level === lvl && d.source === 'ai_prediction').length,
    verified: damages.filter((d) => d.severity_level === lvl && d.source === 'human_verified').length,
  }));

  const priorityChartData = resourcePlans.map((p) => ({
    zone: p.zone_name.split('—')[0].trim(),
    score: p.priority_score,
    populationHundreds: Number((p.affected_population / 100).toFixed(1)),
  }));

  const handleExportPdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    let y = 44;
    const lineH = 15;

    const addLine = (text: string, bold = false, size = 10) => {
      if (y > 780) {
        doc.addPage();
        y = 44;
      }
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      const wrapped = doc.splitTextToSize(text, 510);
      doc.text(wrapped, 42, y);
      y += wrapped.length * (size + 4) + 2;
    };

    addLine('VANGUARD EO — DISASTER ASSESSMENT & RESPONSE REPORT', true, 14);
    addLine(`Mission: ${mission.name} (${mission.disaster_type})`, false, 10);
    addLine(`Region: ${mission.region_name} | Center: ${mission.center_lat.toFixed(4)}, ${mission.center_lng.toFixed(4)}`, false, 10);
    addLine(`Generated: ${new Date().toISOString()}`, false, 9);
    if (mission.is_demo === 1) {
      addLine('NOTICE: Demonstration Simulation Dataset — Not Live Field Observations', true, 9);
    }
    y += 8;

    addLine('1. EXECUTIVE OVERVIEW & DETECTION SUMMARY', true, 11);
    addLine(
      `Total AI Detections: ${detections.length} (${georefDetections.length} georeferenced, ${
        detections.length - georefDetections.length
      } withheld due to incomplete metadata).`
    );
    addLine(
      `Georeferencing Accuracy: Mean Positional Error ${meanGcpError ?? 'N/A'} m across ${gcps.length} Ground Control Points (Target <= 10.0m).`
    );

    if (latestRun) {
      try {
        const syn = JSON.parse(latestRun.coordinator_synthesis_json);
        addLine(`Coordinator Agent Brief: ${syn.executive_brief || ''}`);
      } catch {
        // ignore
      }
    }
    y += 8;

    addLine('2. DAMAGE ASSESSMENT STATISTICS', true, 11);
    for (const dm of damages) {
      addLine(
        `- ${dm.zone_name} [${dm.category}] | Level ${dm.severity_level}/5 (${
          DAMAGE_LABELS[dm.severity_level]
        }) | Source: ${dm.source === 'human_verified' ? 'Human Verified' : 'AI Prediction'} | ${dm.ai_summary}`
      );
    }
    y += 8;

    addLine('3. HIGH-PRIORITY ZONES, ACCESSIBILITY & RESOURCE RECOMMENDATIONS', true, 11);
    for (const p of resourcePlans) {
      addLine(
        `- ${p.zone_name}: Priority ${p.priority_level} (${p.priority_score}/100) | Pop ~${p.affected_population} | Hospital ${p.nearest_hospital_km} km | Road: ${p.road_accessibility} | Status: ${p.confirmation_status}`
      );
      addLine(`  Route: ${p.recommended_route}`, false, 9);
    }
    y += 8;

    addLine('4. GEOREFERENCED OBJECT COORDINATES (SAMPLE)', true, 11);
    for (const det of georefDetections.slice(0, 20)) {
      addLine(
        `- [${det.object_class}] ${det.label} | (${det.lat?.toFixed(6)}, ${det.lng?.toFixed(
          6
        )}) | Conf ${(det.confidence * 100).toFixed(0)}%`,
        false,
        9
      );
    }

    doc.save(`vanguard-${mission.id}-assessment-report.pdf`);
    void lineH;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B1120] px-5 py-3.5 rounded-lg">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Reports &amp; Analytics</h1>
          <p className="text-xs text-slate-400">
            Operational disaster assessment summaries, accuracy telemetry, and validated GeoJSON, CSV, and PDF report exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={`/api/missions/${mission.id}/export/geojson`}
            download
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded border border-slate-700 bg-slate-900 text-cyan-300 hover:bg-slate-800 whitespace-nowrap"
          >
            <FileJson className="w-4 h-4" />
            Export GeoJSON
          </a>
          <a
            href={`/api/missions/${mission.id}/export/csv`}
            download
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded border border-slate-700 bg-slate-900 text-emerald-300 hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export CSV
          </a>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Download PDF Report
          </button>
        </div>
      </div>

      {/* Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">
            Damage Severity Breakdown (AI Prediction vs Human Verified)
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severityChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="severity" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D1526',
                    borderColor: '#1E293B',
                    color: '#F1F5F9',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="ai" name="AI Prediction" fill="#F97316" radius={[3, 3, 0, 0]} />
                <Bar dataKey="verified" name="Human Verified" fill="#10B981" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">
            Priority Score vs Exposed Population (×100)
          </h2>
          <div className="h-64">
            {priorityChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={priorityChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="zone" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D1526',
                      borderColor: '#1E293B',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="score" name="Priority Score (/100)" fill="#EF4444" radius={[3, 3, 0, 0]} />
                  <Bar
                    dataKey="populationHundreds"
                    name="Population (×100)"
                    fill="#06B6D4"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Execute the Multi-Agent Pipeline to populate zone priority analytics.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Structured Report Preview */}
      <div className="border border-slate-800 bg-[#0B1120] p-6 rounded-lg space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <FileText className="w-4 h-4 text-cyan-400" />
          <h2 className="text-base font-semibold text-slate-100">
            Official Disaster Assessment Dossier Preview
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs border-b border-slate-800 pb-4">
          <div>
            <div className="text-slate-400">Mission Identifier</div>
            <div className="font-mono text-slate-100 mt-0.5">{mission.name}</div>
          </div>
          <div>
            <div className="text-slate-400">Georeferenced Records Ready for GIS</div>
            <div className="font-mono text-emerald-400 mt-0.5">
              {georefDetections.length} valid WGS84 features
            </div>
          </div>
          <div>
            <div className="text-slate-400">Mean Georeferencing Error</div>
            <div className="font-mono text-cyan-400 mt-0.5">
              {meanGcpError !== null ? `${meanGcpError} m (Target ≤ 10.0 m)` : 'No GCPs evaluated'}
            </div>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-200 mb-2">
            Georeferenced Detections Register ({georefDetections.length})
          </h3>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3 font-medium">Class</th>
                  <th className="py-2 pr-3 font-medium">Object Label</th>
                  <th className="py-2 pr-3 font-medium">Latitude</th>
                  <th className="py-2 pr-3 font-medium">Longitude</th>
                  <th className="py-2 pr-3 font-medium">Confidence</th>
                  <th className="py-2 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {georefDetections.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2 pr-3 text-cyan-400">{d.object_class}</td>
                    <td className="py-2 pr-3 font-sans text-slate-200">{d.label}</td>
                    <td className="py-2 pr-3 text-slate-200">{d.lat?.toFixed(6)}</td>
                    <td className="py-2 pr-3 text-slate-200">{d.lng?.toFixed(6)}</td>
                    <td className="py-2 pr-3 text-slate-200">{(d.confidence * 100).toFixed(1)}%</td>
                    <td className="py-2 text-right text-slate-400">
                      {new Date(d.created_at).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
