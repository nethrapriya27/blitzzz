import React, { useMemo, useState } from 'react';
import { ArrowRight, Cpu, GitMerge, Play } from 'lucide-react';
import type { MissionStateBundle } from '../api';
import type { AgentId } from '../types';

interface Props {
  state: MissionStateBundle;
  pipelineRunning: boolean;
  onRunPipeline: () => void;
}

const AGENT_DEFINITIONS: Array<{ id: AgentId; title: string; role: string }> = [
  { id: 'agent_1_image', title: 'Agent 1 · Image Analysis', role: 'Satellite & UAV object detection & clustering' },
  { id: 'agent_2_damage', title: 'Agent 2 · Damage Assessment', role: '5-tier structural, road & flood grading' },
  { id: 'agent_3_geospatial', title: 'Agent 3 · Geospatial Analysis', role: 'Dijkstra road network & hospital proximity' },
  { id: 'agent_4_risk', title: 'Agent 4 · Risk Prioritisation', role: 'Multi-factor severity & population scoring' },
  { id: 'agent_5_response', title: 'Agent 5 · Emergency Response', role: 'Rescue dispatch & route planning' },
  { id: 'agent_6_coordinator', title: 'Agent 6 · Coordinator Agent', role: 'Cross-agent synthesis & conflict resolution' },
];

export default function AgentCollaborationCentre({ state, pipelineRunning, onRunPipeline }: Props) {
  const { latestRun } = state;
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId>('agent_6_coordinator');

  const outputs = latestRun?.outputs ?? [];

  const synthesis = useMemo(() => {
    if (!latestRun) return null;
    try {
      return JSON.parse(latestRun.coordinator_synthesis_json);
    } catch {
      return null;
    }
  }, [latestRun]);

  const conflicts: Array<{
    conflict_topic: string;
    agent_a_finding: string;
    agent_b_finding: string;
    resolution: string;
  }> = useMemo(() => {
    if (!latestRun) return [];
    try {
      return JSON.parse(latestRun.conflicts_resolved_json);
    } catch {
      return [];
    }
  }, [latestRun]);

  const activeAgentOutput = outputs.find((o) => o.agent_id === selectedAgentId);
  const parsedStructured = useMemo(() => {
    if (!activeAgentOutput) return null;
    try {
      return JSON.parse(activeAgentOutput.structured_output_json);
    } catch {
      return activeAgentOutput.structured_output_json;
    }
  }, [activeAgentOutput]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B1120] px-5 py-3.5 rounded-lg">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">
            Multi-Agent AI Collaboration Centre
          </h1>
          <p className="text-xs text-slate-400">
            Directed six-agent orchestration exchanging structured geospatial, structural, and logistics schemas with conflict resolution.
          </p>
        </div>
        <button
          type="button"
          onClick={onRunPipeline}
          disabled={pipelineRunning}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60 whitespace-nowrap"
        >
          <Play className="w-4 h-4" />
          <span>{pipelineRunning ? 'Orchestrating Agents...' : 'Execute 6-Agent Collaboration'}</span>
        </button>
      </div>

      {/* Visual Directed Agent Workflow Graph */}
      <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-200">Agent Pipeline Graph</h2>
          {latestRun && (
            <span className="text-xs font-mono text-cyan-400">
              Run {latestRun.id} · Confidence {(latestRun.overall_confidence * 100).toFixed(1)}%
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          {AGENT_DEFINITIONS.map((def, idx) => {
            const out = outputs.find((o) => o.agent_id === def.id);
            const isSelected = selectedAgentId === def.id;
            return (
              <div key={def.id} className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedAgentId(def.id)}
                  className={`flex-1 text-left p-3.5 rounded-md border transition-colors flex flex-col justify-between ${
                    isSelected
                      ? 'border-cyan-400 bg-cyan-500/10'
                      : 'border-slate-800 bg-[#060A13] hover:border-slate-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                      <span className="text-cyan-400">0{idx + 1}</span>
                      <span
                        className={
                          out?.status === 'warning'
                            ? 'text-amber-400'
                            : out?.status === 'completed'
                            ? 'text-emerald-400'
                            : 'text-slate-500'
                        }
                      >
                        {out ? `${out.duration_ms}ms` : 'Pending'}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100">{def.title}</div>
                    <div className="text-[11px] text-slate-400 mt-1">{def.role}</div>
                  </div>
                  {out && (
                    <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-300 line-clamp-2">
                      {out.summary_text}
                    </div>
                  )}
                </button>
                {idx < AGENT_DEFINITIONS.length - 1 && (
                  <div className="hidden xl:flex items-center text-slate-600">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {!latestRun ? (
        <div className="border border-slate-800 bg-[#0B1120] p-8 rounded-lg text-center space-y-3">
          <Cpu className="w-8 h-8 text-cyan-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-200">
            No Multi-Agent Run Recorded for This Mission Yet
          </div>
          <p className="text-xs text-slate-400 max-w-lg mx-auto">
            Click &ldquo;Execute 6-Agent Collaboration&rdquo; to run real Gemini Vision object detection, Dijkstra road accessibility analysis, risk scoring, and Coordinator synthesis across all 6 agents.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Selected Agent Structured Output Inspector */}
          <div className="lg:col-span-7 border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  {activeAgentOutput?.agent_name || 'Agent Output'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">{activeAgentOutput?.summary_text}</p>
              </div>
              <span className="text-xs font-mono text-cyan-400">Structured JSON Payload</span>
            </div>
            <pre className="bg-[#060A13] border border-slate-800 rounded p-4 text-xs font-mono text-slate-200 overflow-auto max-h-[460px] leading-relaxed">
              {JSON.stringify(parsedStructured, null, 2)}
            </pre>
          </div>

          {/* Coordinator Synthesis & Conflict Resolution */}
          <div className="lg:col-span-5 space-y-4">
            <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2.5">
                <GitMerge className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Coordinator Executive Brief
                </h2>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">
                {synthesis?.executive_brief}
              </p>
              {Array.isArray(synthesis?.immediate_actions) && synthesis.immediate_actions.length > 0 && (
                <div className="pt-2 border-t border-slate-800">
                  <div className="text-xs font-semibold text-slate-300 mb-1.5">
                    Immediate Operational Directives
                  </div>
                  <ul className="space-y-1 text-xs text-cyan-300">
                    {synthesis.immediate_actions.map((act: string, i: number) => (
                      <li key={i}>
                        {i + 1}. {act}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="border border-slate-800 bg-[#0B1120] p-5 rounded-lg space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">
                Cross-Agent Conflicts Resolved ({conflicts.length})
              </h3>
              <div className="space-y-3">
                {conflicts.map((c, idx) => (
                  <div
                    key={idx}
                    className="border border-slate-800 bg-[#060A13] p-3 rounded text-xs space-y-1.5"
                  >
                    <div className="font-semibold text-orange-400">{c.conflict_topic}</div>
                    <div className="text-slate-400">
                      <span className="text-slate-300 font-medium">Finding A:</span> {c.agent_a_finding}
                    </div>
                    <div className="text-slate-400">
                      <span className="text-slate-300 font-medium">Finding B:</span> {c.agent_b_finding}
                    </div>
                    <div className="text-emerald-300 pt-1 border-t border-slate-800/80">
                      <span className="font-semibold">Resolution:</span> {c.resolution}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
