import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  FileBarChart2,
  LayoutDashboard,
  Map as MapIcon,
  Menu,
  Play,
  ScanSearch,
  ShieldAlert,
  Truck,
  X,
} from 'lucide-react';
import {
  fetchMissions,
  fetchMissionState,
  runFullPipeline,
  type MissionStateBundle,
} from './api';
import AIDetectionLaboratory from './pages/AIDetectionLaboratory';
import AgentCollaborationCentre from './pages/AgentCollaborationCentre';
import DamageAssessmentCentre from './pages/DamageAssessmentCentre';
import DisasterIntelligenceMap from './pages/DisasterIntelligenceMap';
import EmergencyResourcePlanner from './pages/EmergencyResourcePlanner';
import MissionControlDashboard from './pages/MissionControlDashboard';
import ReportsAndAnalytics from './pages/ReportsAndAnalytics';
import type { Mission } from './types';

type PageKey =
  | 'dashboard'
  | 'map'
  | 'detection'
  | 'damage'
  | 'agents'
  | 'resources'
  | 'reports';

const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Mission Control', icon: LayoutDashboard },
  { key: 'map', label: 'Disaster Map', icon: MapIcon },
  { key: 'detection', label: 'AI Detection Lab', icon: ScanSearch },
  { key: 'damage', label: 'Damage Assessment', icon: ShieldAlert },
  { key: 'agents', label: 'Agent Collaboration', icon: Bot },
  { key: 'resources', label: 'Resource Planner', icon: Truck },
  { key: 'reports', label: 'Reports & Analytics', icon: FileBarChart2 },
];

export default function App() {
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [missions, setMissions] = useState<Mission[]>([]);
  const [selectedMissionId, setSelectedMissionId] = useState<string>('');
  const [missionState, setMissionState] = useState<MissionStateBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [pipelineRunning, setPipelineRunning] = useState(false);
  const [pipelineStageIdx, setPipelineStageIdx] = useState(0);
  const [pipelineMessage, setPipelineMessage] = useState<string | null>(null);

  const loadState = useCallback(async (missionId: string) => {
    const bundle = await fetchMissionState(missionId);
    setMissionState(bundle);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await fetchMissions();
        if (cancelled) return;
        setMissions(list);
        const firstId = list[0]?.id;
        if (firstId) {
          setSelectedMissionId(firstId);
          await loadState(firstId);
        }
      } catch (err: any) {
        if (!cancelled) setError(err.message || 'Failed to connect to VANGUARD EO server');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadState]);

  const handleSelectMission = async (id: string) => {
    setSelectedMissionId(id);
    setError(null);
    setPipelineMessage(null);
    await loadState(id);
  };

  const handleRefresh = async () => {
    if (!selectedMissionId) return;
    await loadState(selectedMissionId);
  };

  const handleMissionCreated = async (newMission: Mission) => {
    const list = await fetchMissions();
    setMissions(list);
    setSelectedMissionId(newMission.id);
    await loadState(newMission.id);
  };

  const handleRunPipeline = async () => {
    if (!selectedMissionId || pipelineRunning) return;
    setPipelineRunning(true);
    setPipelineStageIdx(0);
    setError(null);
    setPipelineMessage(null);

    const timer = window.setInterval(() => {
      setPipelineStageIdx((prev) => (prev < 7 ? prev + 1 : prev));
    }, 1500);

    try {
      await runFullPipeline(selectedMissionId);
      setPipelineStageIdx(8);
      await loadState(selectedMissionId);
      setPipelineMessage(
        'End-to-end disaster pipeline completed: detections georeferenced, road accessibility analyzed, 6-agent synthesis finalized, and resource plans generated.'
      );
    } catch (err: any) {
      setError(err.message || 'Pipeline execution failed');
    } finally {
      window.clearInterval(timer);
      setPipelineRunning(false);
    }
  };

  const currentNav = NAV_ITEMS.find((n) => n.key === activePage) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#060A13] text-slate-100 flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-slate-800 bg-[#080D1A]">
        <div className="h-14 px-5 border-b border-slate-800 flex items-center">
          <span className="font-display text-lg font-bold tracking-wider text-slate-100 whitespace-nowrap">
            VANGUARD EO
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActivePage(item.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/70 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-[11px] text-slate-400 space-y-1">
          <div className="font-medium text-slate-300">Active Mission</div>
          <select
            aria-label="Select Active Mission"
            value={selectedMissionId}
            onChange={(e) => handleSelectMission(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-[#060A13] border border-slate-700 text-slate-100 text-xs"
          >
            {missions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-[#080D1A] border-r border-slate-800 flex flex-col z-10">
            <div className="h-14 px-4 border-b border-slate-800 flex items-center justify-between">
              <span className="font-display text-base font-bold tracking-wider text-slate-100">
                VANGUARD EO
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-400 hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActivePage(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-xs font-medium ${
                      active
                        ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="h-14 border-b border-slate-800 bg-[#080D1A] px-5 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded border border-slate-700 text-slate-300"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs font-mono text-slate-400 truncate">
              VANGUARD EO / <span className="text-slate-100">{currentNav.label}</span>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-4 text-xs text-slate-400 font-mono whitespace-nowrap">
            {missionState?.mission.is_demo === 1 ? (
              <span className="text-amber-300">Demonstration Mode (Simulated Dataset)</span>
            ) : (
              <span>Operational Mission Mode</span>
            )}
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleRunPipeline}
              disabled={pipelineRunning || !selectedMissionId}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{pipelineRunning ? 'Running...' : 'Run Pipeline'}</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-5 lg:p-6 max-w-[1440px] w-full mx-auto space-y-4">
          {pipelineMessage && (
            <div className="border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 px-4 py-2.5 rounded text-xs">
              {pipelineMessage}
            </div>
          )}
          {error && (
            <div className="border border-red-500/40 bg-red-500/10 text-red-300 px-4 py-2.5 rounded text-xs">
              {error}
            </div>
          )}

          {loading || !missionState ? (
            <div className="border border-slate-800 bg-[#0B1120] p-12 rounded-lg text-center text-sm text-slate-400">
              Initializing VANGUARD EO spatial telemetry and database...
            </div>
          ) : (
            <>
              {activePage === 'dashboard' && (
                <MissionControlDashboard
                  state={missionState}
                  pipelineRunning={pipelineRunning}
                  pipelineStageIdx={pipelineStageIdx}
                  onRunPipeline={handleRunPipeline}
                  onRefresh={handleRefresh}
                  onMissionCreated={handleMissionCreated}
                  onNavigate={(p) => setActivePage(p as PageKey)}
                />
              )}
              {activePage === 'map' && <DisasterIntelligenceMap state={missionState} />}
              {activePage === 'detection' && (
                <AIDetectionLaboratory state={missionState} onRefresh={handleRefresh} />
              )}
              {activePage === 'damage' && (
                <DamageAssessmentCentre state={missionState} onRefresh={handleRefresh} />
              )}
              {activePage === 'agents' && (
                <AgentCollaborationCentre
                  state={missionState}
                  pipelineRunning={pipelineRunning}
                  onRunPipeline={handleRunPipeline}
                />
              )}
              {activePage === 'resources' && (
                <EmergencyResourcePlanner
                  state={missionState}
                  pipelineRunning={pipelineRunning}
                  onRunPipeline={handleRunPipeline}
                  onRefresh={handleRefresh}
                />
              )}
              {activePage === 'reports' && <ReportsAndAnalytics state={missionState} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
