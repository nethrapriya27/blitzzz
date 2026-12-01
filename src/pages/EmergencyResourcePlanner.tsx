import React, { useState } from 'react';
import { CheckCircle2, Play, ShieldCheck, XCircle } from 'lucide-react';
import { confirmResourcePlan, type MissionStateBundle } from '../api';
import { AccessibilityText, PriorityIndicator, SeverityIndicator } from '../components/SeverityText';
import type { RecommendedResourceItem, ResourcePlan } from '../types';

interface Props {
  state: MissionStateBundle;
  pipelineRunning: boolean;
  onRunPipeline: () => void;
  onRefresh: () => Promise<void>;
}

export default function EmergencyResourcePlanner({
  state,
  pipelineRunning,
  onRunPipeline,
  onRefresh,
}: Props) {
  const { resourcePlans } = state;
  const [commanderName, setCommanderName] = useState('Ops Commander Chen');
  const [editingPlan, setEditingPlan] = useState<ResourcePlan | null>(null);
  const [editedItems, setEditedItems] = useState<RecommendedResourceItem[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const parseResources = (json: string): RecommendedResourceItem[] => {
    try {
      return JSON.parse(json);
    } catch {
      return [];
    }
  };

  const handleDecision = async (
    plan: ResourcePlan,
    status: 'approved' | 'rejected' | 'modified',
    customResources?: RecommendedResourceItem[],
    decisionNotes?: string
  ) => {
    setSaving(true);
    try {
      await confirmResourcePlan(plan.id, {
        confirmation_status: status,
        confirmed_by: commanderName || 'Duty Commander',
        notes: decisionNotes,
        recommended_resources_json: customResources ? JSON.stringify(customResources) : undefined,
      });
      setEditingPlan(null);
      setNotes('');
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B1120] px-5 py-3.5 rounded-lg">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Emergency Resource Planner</h1>
          <p className="text-xs text-slate-400">
            Prioritised deployment recommendations driven by damage severity, exposed population, hospital distance, and road accessibility. All allocations require human confirmation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="commander-input" className="text-slate-400 whitespace-nowrap">
              Authorizing Officer:
            </label>
            <input
              id="commander-input"
              type="text"
              value={commanderName}
              onChange={(e) => setCommanderName(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100 w-44"
            />
          </div>
          <button
            type="button"
            onClick={onRunPipeline}
            disabled={pipelineRunning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{pipelineRunning ? 'Recomputing...' : 'Generate Resource Plan'}</span>
          </button>
        </div>
      </div>

      {resourcePlans.length === 0 ? (
        <div className="border border-slate-800 bg-[#0B1120] p-10 rounded-lg text-center space-y-3">
          <ShieldCheck className="w-8 h-8 text-cyan-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-200">
            No Resource Deployment Plans Generated Yet
          </div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Run the multi-agent pipeline to compute Dijkstra road-network accessibility and generate prioritized emergency dispatch recommendations.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {resourcePlans.map((plan) => {
            const resources = parseResources(plan.recommended_resources_json);
            return (
              <div
                key={plan.id}
                className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-base font-semibold text-slate-100">{plan.zone_name}</h2>
                      <PriorityIndicator level={plan.priority_level} score={plan.priority_score} />
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400">
                      <span>
                        Coords {plan.lat.toFixed(4)}, {plan.lng.toFixed(4)}
                      </span>
                      <span>·</span>
                      <span>Exposed Pop ~{plan.affected_population.toLocaleString()}</span>
                      <span>·</span>
                      <span>Hospital {plan.nearest_hospital_km} km</span>
                      <span>·</span>
                      <SeverityIndicator level={plan.damage_severity} />
                      <span>·</span>
                      <AccessibilityText status={plan.road_accessibility} />
                    </div>
                  </div>

                  {/* Confirmation Status & Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {plan.confirmation_status === 'pending_human_confirmation' ? (
                      <>
                        <span className="text-xs font-mono text-amber-400 mr-2">
                          Awaiting Human Confirmation
                        </span>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleDecision(plan, 'approved')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve Dispatch
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            setEditingPlan(plan);
                            setEditedItems(resources);
                            setNotes(plan.notes || '');
                          }}
                          className="px-3 py-1.5 text-xs rounded border border-slate-700 bg-slate-900 text-cyan-300 hover:bg-slate-800"
                        >
                          Modify Quantities
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleDecision(plan, 'rejected', undefined, 'Held by commander')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-red-500/40 text-red-300 hover:bg-red-500/10"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </>
                    ) : (
                      <div className="text-right font-mono text-xs">
                        <div
                          className={
                            plan.confirmation_status === 'rejected'
                              ? 'text-red-400'
                              : 'text-emerald-400'
                          }
                        >
                          {plan.confirmation_status === 'approved'
                            ? '● Commander Approved'
                            : plan.confirmation_status === 'modified'
                            ? '● Modified & Approved'
                            : '✖ Rejected'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {plan.confirmed_by} ·{' '}
                          {plan.confirmed_at ? new Date(plan.confirmed_at).toLocaleTimeString() : ''}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Why This Location Received Its Priority + Route */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-5 space-y-2 text-xs">
                    <div className="font-semibold text-slate-300">Priority Rationale</div>
                    <p className="text-slate-300 leading-relaxed">{plan.explanation}</p>
                    <div className="pt-2 border-t border-slate-800/80">
                      <span className="text-slate-400 font-medium">Recommended Access Route: </span>
                      <span className="font-mono text-cyan-300">{plan.recommended_route}</span>
                    </div>
                  </div>

                  {/* 6-Category Resource Matrix */}
                  <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {resources.map((item, idx) => (
                      <div
                        key={idx}
                        className="border border-slate-800 bg-[#060A13] p-3 rounded flex flex-col justify-between"
                      >
                        <div className="text-[11px] text-slate-400">{item.resource_type}</div>
                        <div className="mt-1 font-mono">
                          <span className="text-xl font-bold text-slate-100 tabular-nums">
                            {item.quantity}
                          </span>
                          <span className="text-[11px] text-slate-400 ml-1.5">{item.unit}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modify Quantities Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg border border-slate-700 bg-[#0D1526] p-5 rounded-lg space-y-4">
            <h3 className="text-base font-semibold text-slate-100">
              Adjust Resource Allocation: {editingPlan.zone_name}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {editedItems.map((item, i) => (
                <div key={i}>
                  <label className="block text-xs text-slate-400 mb-1">
                    {item.resource_type} ({item.unit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={item.quantity}
                    onChange={(e) => {
                      const next = [...editedItems];
                      next[i] = { ...next[i], quantity: Math.max(0, Number(e.target.value)) };
                      setEditedItems(next);
                    }}
                    className="w-full px-3 py-1.5 font-mono text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
                  />
                </div>
              ))}
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Commander Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason for adjustment..."
                className="w-full px-3 py-2 text-xs rounded bg-[#060A13] border border-slate-700 text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-3 py-2 text-xs rounded border border-slate-700 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleDecision(editingPlan, 'modified', editedItems, notes)}
                className="px-4 py-2 text-xs font-semibold rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400"
              >
                Save &amp; Approve Modified Plan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
