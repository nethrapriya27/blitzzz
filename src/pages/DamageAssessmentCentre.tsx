import React, { useMemo, useState } from 'react';
import { Check, GitCompare, ShieldAlert } from 'lucide-react';
import {
  compareBeforeAfter,
  verifyDamageAssessment,
  type MissionStateBundle,
} from '../api';
import { SeverityIndicator } from '../components/SeverityText';
import { DAMAGE_LABELS, type DamageAssessment, type DamageSeverityLevel } from '../types';

interface Props {
  state: MissionStateBundle;
  onRefresh: () => Promise<void>;
}

export default function DamageAssessmentCentre({ state, onRefresh }: Props) {
  const { mission, assets, damages } = state;

  const beforeCandidates = useMemo(
    () => assets.filter((a) => a.kind === 'satellite_before' || a.kind === 'uav_image'),
    [assets]
  );
  const afterCandidates = useMemo(
    () => assets.filter((a) => a.kind === 'satellite_after' || a.kind === 'uav_image'),
    [assets]
  );

  const [beforeId, setBeforeId] = useState(
    assets.find((a) => a.kind === 'satellite_before')?.id || beforeCandidates[0]?.id || ''
  );
  const [afterId, setAfterId] = useState(
    assets.find((a) => a.kind === 'satellite_after')?.id || afterCandidates[0]?.id || ''
  );
  const [sliderPct, setSliderPct] = useState(50);
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<{
    change_summary: string;
    inundation_increase_pct: number;
    newly_damaged_structures: string[];
    severed_corridors: string[];
    preserved_assets: string[];
  } | null>(null);

  const [editingDmg, setEditingDmg] = useState<DamageAssessment | null>(null);
  const [verifyLevel, setVerifyLevel] = useState<DamageSeverityLevel>(4);
  const [verifierName, setVerifierName] = useState('Structural Assessment Lead');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [savingVerify, setSavingVerify] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const beforeAsset = assets.find((a) => a.id === beforeId) || beforeCandidates[0];
  const afterAsset = assets.find((a) => a.id === afterId) || afterCandidates[0];

  const handleRunComparison = async () => {
    if (!beforeAsset || !afterAsset) return;
    setComparing(true);
    setErrorMsg(null);
    try {
      const res = await compareBeforeAfter(mission.id, beforeAsset.id, afterAsset.id);
      setComparison(res.comparison);
    } catch (err: any) {
      setErrorMsg(err.message || 'Before-and-after comparison failed');
    } finally {
      setComparing(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDmg) return;
    setSavingVerify(true);
    try {
      await verifyDamageAssessment(editingDmg.id, {
        severity_level: verifyLevel,
        verified_by: verifierName,
        notes: verifyNotes,
      });
      setEditingDmg(null);
      setVerifyNotes('');
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err.message || 'Verification failed');
    } finally {
      setSavingVerify(false);
    }
  };

  const severityCounts = [1, 2, 3, 4, 5].map((lvl) => ({
    level: lvl as DamageSeverityLevel,
    label: DAMAGE_LABELS[lvl as DamageSeverityLevel],
    count: damages.filter((d) => d.severity_level === lvl).length,
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B1120] px-5 py-3.5 rounded-lg">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Damage Assessment Centre</h1>
          <p className="text-xs text-slate-400">
            5-tier structural, road, and flood severity grading with explicit separation between AI predictions and human-verified field assessments.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <span className="text-cyan-400">
            AI Predictions: {damages.filter((d) => d.source === 'ai_prediction').length}
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-emerald-400">
            Human Verified: {damages.filter((d) => d.source === 'human_verified').length}
          </span>
        </div>
      </div>

      {errorMsg && (
        <div className="border border-red-500/40 bg-red-500/10 text-red-300 px-4 py-2.5 rounded text-xs">
          {errorMsg}
        </div>
      )}

      {/* 5-Level Damage Classification Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {severityCounts.map((s) => (
          <div key={s.level} className="border border-slate-800 bg-[#0B1120] p-3.5 rounded-lg">
            <div className="text-xs font-mono text-slate-400">Class {s.level}</div>
            <div className="text-2xl font-mono font-bold text-slate-100 mt-1 tabular-nums">
              {s.count}
            </div>
            <div className="mt-1">
              <SeverityIndicator level={s.level} />
            </div>
          </div>
        ))}
      </div>

      {/* Before-and-After Multi-Temporal Comparison Module */}
      <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Before-and-After Multi-Temporal Comparison
            </h2>
            <p className="text-xs text-slate-400">
              Drag the split comparator to inspect pre-disaster baseline vs post-disaster flood inundation, or run Gemini Vision change detection.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={beforeId}
              onChange={(e) => setBeforeId(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
            >
              {beforeCandidates.map((a) => (
                <option key={a.id} value={a.id}>
                  Before: {a.filename}
                </option>
              ))}
            </select>
            <select
              value={afterId}
              onChange={(e) => setAfterId(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
            >
              {afterCandidates.map((a) => (
                <option key={a.id} value={a.id}>
                  After: {a.filename}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleRunComparison}
              disabled={comparing || !beforeAsset || !afterAsset}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>{comparing ? 'Analyzing Delta...' : 'Analyze Multi-Temporal Delta'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 space-y-2">
            {beforeAsset && afterAsset ? (
              <>
                <div className="relative w-full aspect-[4/3] rounded overflow-hidden border border-slate-800 bg-[#060A13] select-none">
                  {/* After Image (Full background) */}
                  <img
                    src={afterAsset.url}
                    alt="Post-disaster"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  {/* Before Image (Clipped left side) */}
                  <div
                    style={{ width: `${sliderPct}%` }}
                    className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-cyan-400"
                  >
                    <img
                      src={beforeAsset.url}
                      alt="Pre-disaster"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover max-w-none"
                      style={{ width: '100%', height: '100%' }}
                    />
                  </div>
                  <div className="absolute top-3 left-3 bg-[#060A13]/85 border border-slate-700 px-2 py-1 text-[11px] font-mono text-slate-200 rounded">
                    PRE-DISASTER · {new Date(beforeAsset.captured_at).toLocaleDateString()}
                  </div>
                  <div className="absolute top-3 right-3 bg-[#060A13]/85 border border-orange-500/50 px-2 py-1 text-[11px] font-mono text-orange-300 rounded">
                    POST-DISASTER · {new Date(afterAsset.captured_at).toLocaleDateString()}
                  </div>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={sliderPct}
                  onChange={(e) => setSliderPct(Number(e.target.value))}
                  aria-label="Before and after image wipe position"
                  className="w-full accent-cyan-400"
                />
              </>
            ) : (
              <div className="text-xs text-slate-400 py-8 text-center">
                Upload pre- and post-disaster imagery to use the comparator.
              </div>
            )}
          </div>

          {/* Multi-Temporal Change Analysis Output */}
          <div className="lg:col-span-5 border border-slate-800 bg-[#060A13] p-4 rounded-md flex flex-col justify-between">
            {comparison ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="font-semibold text-cyan-400">Multi-Temporal Change Report</span>
                  <span className="font-mono text-orange-400">
                    +{comparison.inundation_increase_pct}% Inundated Area
                  </span>
                </div>
                <p className="text-slate-200 leading-relaxed">{comparison.change_summary}</p>
                <div>
                  <div className="text-slate-400 font-medium mb-1">Newly Damaged Structures</div>
                  <ul className="space-y-1 text-orange-300 font-mono">
                    {comparison.newly_damaged_structures.map((s, i) => (
                      <li key={i}>• {s}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="text-slate-400 font-medium mb-1">Severed Corridors</div>
                  <ul className="space-y-1 text-red-300 font-mono">
                    {comparison.severed_corridors.map((s, i) => (
                      <li key={i}>• {s}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="text-slate-400 font-medium mb-1">Preserved Elevated Assets</div>
                  <ul className="space-y-1 text-emerald-300 font-mono">
                    {comparison.preserved_assets.map((s, i) => (
                      <li key={i}>• {s}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-400 my-auto text-center px-4">
                Click &ldquo;Analyze Multi-Temporal Delta&rdquo; to compare the selected pre-disaster and post-disaster frames with Gemini Vision.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Assessments Table with Human Verification Workflow */}
      <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100">
            Structural, Road &amp; Flood Assessments
          </h2>
          <span className="text-xs text-slate-400">
            AI predictions require human engineer verification before final field sign-off
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3 font-medium">Zone</th>
                <th className="py-2 pr-3 font-medium">Category</th>
                <th className="py-2 pr-3 font-medium">Severity Classification</th>
                <th className="py-2 pr-3 font-medium">Summary</th>
                <th className="py-2 pr-3 font-medium">Verification Status</th>
                <th className="py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {damages.map((dm) => (
                <tr key={dm.id} className="hover:bg-slate-900/50 align-top">
                  <td className="py-3 pr-3 font-medium text-slate-100 whitespace-nowrap">
                    {dm.zone_name}
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-400 capitalize">{dm.category}</td>
                  <td className="py-3 pr-3 whitespace-nowrap">
                    <SeverityIndicator level={dm.severity_level} />
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      Conf {(dm.confidence * 100).toFixed(0)}% · {(dm.affected_area_sq_m / 10000).toFixed(2)} ha
                    </div>
                  </td>
                  <td className="py-3 pr-3 text-slate-300 max-w-md">{dm.ai_summary}</td>
                  <td className="py-3 pr-3 font-mono whitespace-nowrap">
                    {dm.source === 'human_verified' ? (
                      <div className="text-emerald-400">
                        <div>Verified · {dm.verified_by}</div>
                        {dm.verified_at && (
                          <div className="text-[10px] text-slate-500">
                            {new Date(dm.verified_at).toLocaleString()}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-amber-400 inline-flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" /> AI Prediction (Unverified)
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDmg(dm);
                        setVerifyLevel(dm.severity_level);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-slate-700 bg-slate-900 text-cyan-300 hover:bg-slate-800"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {dm.source === 'human_verified' ? 'Update' : 'Verify'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Verification Modal */}
      {editingDmg && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleVerifySubmit}
            className="w-full max-w-md border border-slate-700 bg-[#0D1526] p-5 rounded-lg space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-100">
              Verify Assessment: {editingDmg.zone_name}
            </h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Confirmed Severity Level</label>
              <select
                value={verifyLevel}
                onChange={(e) => setVerifyLevel(Number(e.target.value) as DamageSeverityLevel)}
                className="w-full px-3 py-2 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
              >
                <option value={1}>1 · No visible damage</option>
                <option value={2}>2 · Minor damage</option>
                <option value={3}>3 · Moderate damage</option>
                <option value={4}>4 · Severe damage</option>
                <option value={5}>5 · Completely destroyed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Verifying Officer / Engineer</label>
              <input
                type="text"
                required
                value={verifierName}
                onChange={(e) => setVerifierName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Field Verification Notes</label>
              <textarea
                rows={3}
                value={verifyNotes}
                onChange={(e) => setVerifyNotes(e.target.value)}
                placeholder="Optional field confirmation notes..."
                className="w-full px-3 py-2 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingDmg(null)}
                className="px-3 py-2 text-xs rounded border border-slate-700 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingVerify}
                className="px-4 py-2 text-xs font-semibold rounded bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              >
                {savingVerify ? 'Saving...' : 'Mark Human Verified'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
