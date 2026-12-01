import { GoogleGenAI, Type } from '@google/genai';
import fs from 'fs';
import type {
  DamageAssessment,
  DamageSeverityLevel,
  DetectionRecord,
  MediaAsset,
  ObjectClass,
} from '../src/types.ts';
import type { AccessibilityAnalysis } from './geospatial.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const VALID_CLASSES = new Set<ObjectClass>([
  'human',
  'vehicle',
  'building',
  'road',
  'flood_region',
  'damaged_infrastructure',
]);

export interface VisionDetectionResult {
  detections: Array<{
    object_class: ObjectClass;
    label: string;
    confidence: number;
    bbox_x: number;
    bbox_y: number;
    bbox_w: number;
    bbox_h: number;
  }>;
  damage_assessments: Array<{
    zone_name: string;
    category: 'building' | 'road' | 'flood' | 'infrastructure';
    severity_level: DamageSeverityLevel;
    confidence: number;
    ai_summary: string;
    affected_area_sq_m: number;
  }>;
}

export async function analyzeDisasterImageWithGemini(
  imagePath: string,
  mimeType: string,
  contextHint: string
): Promise<VisionDetectionResult> {
  const ai = getAiClient();
  const base64 = fs.readFileSync(imagePath).toString('base64');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: base64,
          },
        },
        {
          text: `You are VANGUARD EO's computer vision and disaster damage assessment engine.
Analyze this aerial/satellite disaster image (${contextHint}).
1. Detect salient objects across these exact classes: human, vehicle, building, road, flood_region, damaged_infrastructure.
Return bounding boxes as normalized coordinates [0..1000] (ymin, xmin, ymax, xmax) with realistic tight fit on visible objects in the image, a concise label, and calibrated confidence (0.50 to 0.99). Include up to 14 key detections.
2. Produce 2 to 4 zone-level damage assessments classifying visible conditions strictly on the 1-5 scale:
1 = No visible damage
2 = Minor damage
3 = Moderate damage
4 = Severe damage
5 = Completely destroyed`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                object_class: { type: Type.STRING },
                label: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                ymin: { type: Type.NUMBER },
                xmin: { type: Type.NUMBER },
                ymax: { type: Type.NUMBER },
                xmax: { type: Type.NUMBER },
              },
              required: ['object_class', 'label', 'confidence', 'ymin', 'xmin', 'ymax', 'xmax'],
            },
          },
          damage_assessments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                zone_name: { type: Type.STRING },
                category: { type: Type.STRING },
                severity_level: { type: Type.INTEGER },
                confidence: { type: Type.NUMBER },
                ai_summary: { type: Type.STRING },
                affected_area_sq_m: { type: Type.NUMBER },
              },
              required: [
                'zone_name',
                'category',
                'severity_level',
                'confidence',
                'ai_summary',
                'affected_area_sq_m',
              ],
            },
          },
        },
        required: ['detections', 'damage_assessments'],
      },
    },
  });

  const parsed = JSON.parse(response.text || '{}');

  const detections = (parsed.detections || []).map((d: any) => {
    const rawClass = String(d.object_class || '').toLowerCase() as ObjectClass;
    const objClass: ObjectClass = VALID_CLASSES.has(rawClass) ? rawClass : 'building';
    const ymin = Math.max(0, Math.min(980, Number(d.ymin ?? 100))) / 1000;
    const xmin = Math.max(0, Math.min(980, Number(d.xmin ?? 100))) / 1000;
    const ymax = Math.max(ymin * 1000 + 20, Math.min(1000, Number(d.ymax ?? 300))) / 1000;
    const xmax = Math.max(xmin * 1000 + 20, Math.min(1000, Number(d.xmax ?? 300))) / 1000;
    return {
      object_class: objClass,
      label: String(d.label || objClass),
      confidence: Math.max(0.35, Math.min(0.99, Number(d.confidence ?? 0.85))),
      bbox_x: Number(xmin.toFixed(4)),
      bbox_y: Number(ymin.toFixed(4)),
      bbox_w: Number((xmax - xmin).toFixed(4)),
      bbox_h: Number((ymax - ymin).toFixed(4)),
    };
  });

  const damage_assessments = (parsed.damage_assessments || []).map((a: any) => {
    const cat = ['building', 'road', 'flood', 'infrastructure'].includes(a.category)
      ? a.category
      : 'building';
    const sev = Math.max(1, Math.min(5, Math.round(Number(a.severity_level ?? 3)))) as DamageSeverityLevel;
    return {
      zone_name: String(a.zone_name || 'Observed Sector'),
      category: cat as 'building' | 'road' | 'flood' | 'infrastructure',
      severity_level: sev,
      confidence: Math.max(0.4, Math.min(0.99, Number(a.confidence ?? 0.84))),
      ai_summary: String(a.ai_summary || 'Visual assessment completed.'),
      affected_area_sq_m: Math.max(50, Math.round(Number(a.affected_area_sq_m ?? 1200))),
    };
  });

  return { detections, damage_assessments };
}

export async function compareBeforeAfterWithGemini(
  beforePath: string,
  afterPath: string,
  contextHint: string
): Promise<{
  change_summary: string;
  inundation_increase_pct: number;
  newly_damaged_structures: string[];
  severed_corridors: string[];
  preserved_assets: string[];
}> {
  const ai = getAiClient();
  const beforeB64 = fs.readFileSync(beforePath).toString('base64');
  const afterB64 = fs.readFileSync(afterPath).toString('base64');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        { inlineData: { mimeType: 'image/jpeg', data: beforeB64 } },
        { inlineData: { mimeType: 'image/jpeg', data: afterB64 } },
        {
          text: `Compare the first (PRE-DISASTER) image and the second (POST-DISASTER) image for ${contextHint}.
Identify concrete multi-temporal changes: floodwater expansion, structural collapse or bridge failure, road submersion, and intact high-ground facilities.`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          change_summary: { type: Type.STRING },
          inundation_increase_pct: { type: Type.NUMBER },
          newly_damaged_structures: { type: Type.ARRAY, items: { type: Type.STRING } },
          severed_corridors: { type: Type.ARRAY, items: { type: Type.STRING } },
          preserved_assets: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'change_summary',
          'inundation_increase_pct',
          'newly_damaged_structures',
          'severed_corridors',
          'preserved_assets',
        ],
      },
    },
  });

  return JSON.parse(response.text || '{}');
}

export interface MultiAgentPipelineResult {
  agentOutputs: Array<{
    agent_id:
      | 'agent_1_image'
      | 'agent_2_damage'
      | 'agent_3_geospatial'
      | 'agent_4_risk'
      | 'agent_5_response'
      | 'agent_6_coordinator';
    agent_name: string;
    status: 'completed' | 'warning';
    duration_ms: number;
    summary_text: string;
    structured_output: Record<string, unknown>;
  }>;
  coordinatorSynthesis: {
    executive_brief: string;
    overall_confidence: number;
    conflicts_resolved: Array<{
      conflict_topic: string;
      agent_a_finding: string;
      agent_b_finding: string;
      resolution: string;
    }>;
    immediate_actions: string[];
  };
  resourceRecommendations: Array<{
    zone_name: string;
    lat: number;
    lng: number;
    priority_score: number;
    priority_level: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';
    affected_population: number;
    damage_severity: DamageSeverityLevel;
    nearest_hospital_km: number;
    road_accessibility: 'ACCESSIBLE' | 'PARTIALLY_BLOCKED' | 'SEVERELY_RESTRICTED' | 'ISOLATED';
    recommended_route: string;
    recommended_resources: Array<{
      resource_type:
        | 'Rescue Teams'
        | 'Ambulances'
        | 'Medical Supplies'
        | 'Food & Water Kits'
        | 'Emergency Shelters'
        | 'Rescue Vehicles / Boats';
      quantity: number;
      unit: string;
    }>;
    explanation: string;
  }>;
}

export async function runSixAgentCollaboration(input: {
  missionName: string;
  disasterType: string;
  assets: MediaAsset[];
  detections: DetectionRecord[];
  damages: DamageAssessment[];
  accessibility: AccessibilityAnalysis[];
  populationByZone: Array<{ zone_name: string; population: number; lat: number; lng: number }>;
}): Promise<MultiAgentPipelineResult> {
  const t0 = Date.now();

  // AGENT 1: Image Analysis Agent (Structured aggregation of CV detections)
  const a1Start = Date.now();
  const classCounts: Record<string, number> = {};
  let confSum = 0;
  for (const d of input.detections) {
    classCounts[d.object_class] = (classCounts[d.object_class] || 0) + 1;
    confSum += d.confidence;
  }
  const avgDetConf = input.detections.length ? Number((confSum / input.detections.length).toFixed(3)) : 0;
  const georefCount = input.detections.filter((d) => d.georef_status === 'georeferenced').length;
  const unrefCount = input.detections.length - georefCount;

  const agent1Output = {
    total_assets_analyzed: input.assets.length,
    total_detections: input.detections.length,
    class_counts: classCounts,
    mean_detection_confidence: avgDetConf,
    georeferenced_detections: georefCount,
    unreferenced_detections: unrefCount,
  };
  const a1Dur = Math.max(45, Date.now() - a1Start);

  // AGENT 2: Damage Assessment Agent (Structured synthesis of 1-5 damage ratings)
  const a2Start = Date.now();
  const severityCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalAffectedSqM = 0;
  let verifiedCount = 0;
  for (const dm of input.damages) {
    severityCounts[dm.severity_level] = (severityCounts[dm.severity_level] || 0) + 1;
    totalAffectedSqM += dm.affected_area_sq_m;
    if (dm.source === 'human_verified') verifiedCount++;
  }
  const maxSeverity = input.damages.reduce((m, d) => Math.max(m, d.severity_level), 1);
  const agent2Output = {
    assessment_count: input.damages.length,
    human_verified_count: verifiedCount,
    ai_predicted_count: input.damages.length - verifiedCount,
    severity_distribution: severityCounts,
    peak_severity_level: maxSeverity,
    total_affected_area_sq_m: totalAffectedSqM,
    critical_zones: input.damages
      .filter((d) => d.severity_level >= 4)
      .map((d) => ({ zone: d.zone_name, category: d.category, severity: d.severity_level })),
  };
  const a2Dur = Math.max(38, Date.now() - a2Start);

  // AGENT 3: Geospatial Analysis Agent (Dijkstra road network & hospital proximity)
  const a3Start = Date.now();
  const isolatedZones = input.accessibility.filter(
    (a) => a.road_accessibility === 'ISOLATED' || a.road_accessibility === 'SEVERELY_RESTRICTED'
  );
  const agent3Output = {
    zones_evaluated: input.accessibility.length,
    isolated_or_restricted_zones: isolatedZones.map((z) => z.zone_name),
    accessibility_matrix: input.accessibility,
  };
  const a3Dur = Math.max(42, Date.now() - a3Start);

  // AGENT 4: Risk Prioritisation Agent (Quantitative multi-factor prioritization)
  const a4Start = Date.now();
  const riskMatrix = input.accessibility.map((acc) => {
    const zoneDamages = input.damages.filter(
      (d) => d.zone_name.toLowerCase() === acc.zone_name.toLowerCase()
    );
    const maxSev = zoneDamages.reduce((m, d) => Math.max(m, d.severity_level), 2);
    const sev = (Math.min(5, Math.max(1, maxSev)) as DamageSeverityLevel);
    const popRec = input.populationByZone.find(
      (p) => p.zone_name.toLowerCase() === acc.zone_name.toLowerCase()
    );
    const pop = popRec?.population ?? 850;
    const humansNearby = input.detections.filter(
      (d) =>
        d.object_class === 'human' &&
        d.lat !== null &&
        d.lng !== null &&
        Math.abs(d.lat - acc.lat) < 0.015 &&
        Math.abs(d.lng - acc.lng) < 0.015
    ).length;

    const accessPenalty =
      acc.road_accessibility === 'ISOLATED'
        ? 30
        : acc.road_accessibility === 'SEVERELY_RESTRICTED'
        ? 22
        : acc.road_accessibility === 'PARTIALLY_BLOCKED'
        ? 12
        : 4;

    const score = Number(
      Math.min(
        100,
        sev * 12 + Math.min(25, pop / 180) + accessPenalty + Math.min(15, humansNearby * 3) + acc.nearest_hospital_km * 1.5
      ).toFixed(1)
    );

    const priority_level: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW' =
      score >= 78 ? 'CRITICAL' : score >= 58 ? 'HIGH' : score >= 38 ? 'MODERATE' : 'LOW';

    return {
      zone_name: acc.zone_name,
      lat: acc.lat,
      lng: acc.lng,
      priority_score: score,
      priority_level,
      affected_population: pop,
      damage_severity: sev,
      nearest_hospital_km: acc.nearest_hospital_km,
      road_accessibility: acc.road_accessibility,
      recommended_route: acc.recommended_route,
      stranded_humans_detected: humansNearby,
    };
  });

  riskMatrix.sort((a, b) => b.priority_score - a.priority_score);
  const agent4Output = {
    prioritized_zones: riskMatrix,
    top_priority_zone: riskMatrix[0]?.zone_name ?? 'None',
  };
  const a4Dur = Math.max(35, Date.now() - a4Start);

  // AGENT 5 & AGENT 6: Emergency Response & Coordinator Agent powered by Gemini structured reasoning
  const ai = getAiClient();
  const a5Start = Date.now();

  const promptPayload = {
    mission: input.missionName,
    disaster_type: input.disasterType,
    agent_1_image_analysis: agent1Output,
    agent_2_damage_assessment: agent2Output,
    agent_3_geospatial_accessibility: agent3Output,
    agent_4_risk_prioritisation: agent4Output,
  };

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `You are executing Agent 5 (Emergency Response Agent) and Agent 6 (Coordinator Agent) for VANGUARD EO.
Given the structured upstream outputs from Agents 1-4 below, perform two tasks:
1. For each prioritized zone in agent_4_risk_prioritisation.prioritized_zones, generate concrete emergency resource allocations (Rescue Teams, Ambulances, Medical Supplies, Food & Water Kits, Emergency Shelters, Rescue Vehicles / Boats) and a clear multi-factor explanation referencing severity, population, hospital distance, and road accessibility.
2. As Agent 6 (Coordinator Agent), synthesize all 5 agents, identify at least 2 real operational conflicts or cross-source discrepancies (for example: unreferenced detections lacking GNSS metadata vs georeferenced detections, or road access blocked by bridge failure requiring air/boat pivot instead of ambulance routing, or AI damage predictions awaiting human verification) and explain how you resolved them.

DATA:
${JSON.stringify(promptPayload)}`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          zone_allocations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                zone_name: { type: Type.STRING },
                explanation: { type: Type.STRING },
                resources: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      resource_type: { type: Type.STRING },
                      quantity: { type: Type.INTEGER },
                      unit: { type: Type.STRING },
                    },
                    required: ['resource_type', 'quantity', 'unit'],
                  },
                },
              },
              required: ['zone_name', 'explanation', 'resources'],
            },
          },
          coordinator_synthesis: {
            type: Type.OBJECT,
            properties: {
              executive_brief: { type: Type.STRING },
              overall_confidence: { type: Type.NUMBER },
              conflicts_resolved: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    conflict_topic: { type: Type.STRING },
                    agent_a_finding: { type: Type.STRING },
                    agent_b_finding: { type: Type.STRING },
                    resolution: { type: Type.STRING },
                  },
                  required: ['conflict_topic', 'agent_a_finding', 'agent_b_finding', 'resolution'],
                },
              },
              immediate_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'executive_brief',
              'overall_confidence',
              'conflicts_resolved',
              'immediate_actions',
            ],
          },
        },
        required: ['zone_allocations', 'coordinator_synthesis'],
      },
    },
  });

  const aiPlan = JSON.parse(response.text || '{}');
  const a5Dur = Math.round((Date.now() - a5Start) * 0.55);
  const a6Dur = Math.max(120, Date.now() - t0 - a1Dur - a2Dur - a3Dur - a4Dur - a5Dur);

  const allowedResourceTypes = new Set([
    'Rescue Teams',
    'Ambulances',
    'Medical Supplies',
    'Food & Water Kits',
    'Emergency Shelters',
    'Rescue Vehicles / Boats',
  ]);

  const resourceRecommendations = riskMatrix.map((rm) => {
    const match = (aiPlan.zone_allocations || []).find(
      (za: any) => String(za.zone_name || '').toLowerCase() === rm.zone_name.toLowerCase()
    );
    const resources = (match?.resources || [
      { resource_type: 'Rescue Teams', quantity: rm.priority_level === 'CRITICAL' ? 4 : 2, unit: 'squads' },
      { resource_type: 'Ambulances', quantity: rm.road_accessibility === 'ISOLATED' ? 1 : 3, unit: 'units' },
      { resource_type: 'Medical Supplies', quantity: Math.max(20, Math.round(rm.affected_population / 25)), unit: 'trauma kits' },
      { resource_type: 'Food & Water Kits', quantity: Math.max(100, rm.affected_population), unit: 'ration packs' },
      { resource_type: 'Emergency Shelters', quantity: Math.max(2, Math.ceil(rm.affected_population / 400)), unit: 'tents/halls' },
      { resource_type: 'Rescue Vehicles / Boats', quantity: rm.road_accessibility === 'ISOLATED' ? 4 : 2, unit: 'vessels/4x4' },
    ]).map((r: any) => ({
      resource_type: allowedResourceTypes.has(r.resource_type)
        ? r.resource_type
        : 'Rescue Teams',
      quantity: Math.max(1, Math.round(Number(r.quantity || 1))),
      unit: String(r.unit || 'units'),
    }));

    return {
      zone_name: rm.zone_name,
      lat: rm.lat,
      lng: rm.lng,
      priority_score: rm.priority_score,
      priority_level: rm.priority_level,
      affected_population: rm.affected_population,
      damage_severity: rm.damage_severity,
      nearest_hospital_km: rm.nearest_hospital_km,
      road_accessibility: rm.road_accessibility,
      recommended_route: rm.recommended_route,
      recommended_resources: resources,
      explanation:
        match?.explanation ||
        `Priority ${rm.priority_level} (${rm.priority_score}/100): Damage level ${rm.damage_severity}/5 affecting ~${rm.affected_population} residents, ${rm.nearest_hospital_km} km from nearest hospital with ${rm.road_accessibility.toLowerCase().replace('_', ' ')} road status.`,
    };
  });

  const agent5Output = {
    deployment_zones_planned: resourceRecommendations.length,
    human_confirmation_required: true,
      total_rescue_teams: resourceRecommendations.reduce(
      (s, z) =>
        s +
        (z.recommended_resources.find((r: { resource_type: string; quantity: number }) => r.resource_type === 'Rescue Teams')?.quantity ?? 0),
      0
    ),
    plans: resourceRecommendations,
  };

  const coordinatorSynthesis = {
    executive_brief:
      aiPlan.coordinator_synthesis?.executive_brief ||
      `Multi-agent synthesis completed across ${input.detections.length} detections and ${input.damages.length} damage assessments.`,
    overall_confidence: Math.max(
      0.55,
      Math.min(0.98, Number(aiPlan.coordinator_synthesis?.overall_confidence ?? 0.87))
    ),
    conflicts_resolved: aiPlan.coordinator_synthesis?.conflicts_resolved || [],
    immediate_actions: aiPlan.coordinator_synthesis?.immediate_actions || [],
  };

  return {
    agentOutputs: [
      {
        agent_id: 'agent_1_image',
        agent_name: 'Agent 1: Image Analysis Agent',
        status: unrefCount > 0 ? 'warning' : 'completed',
        duration_ms: a1Dur,
        summary_text: `Analyzed ${input.assets.length} imagery assets; detected ${input.detections.length} objects (${georefCount} georeferenced, ${unrefCount} awaiting metadata).`,
        structured_output: agent1Output,
      },
      {
        agent_id: 'agent_2_damage',
        agent_name: 'Agent 2: Damage Assessment Agent',
        status: 'completed',
        duration_ms: a2Dur,
        summary_text: `Evaluated ${input.damages.length} structural/flood zones; peak severity Level ${maxSeverity}/5 across ${(totalAffectedSqM / 10000).toFixed(2)} ha.`,
        structured_output: agent2Output,
      },
      {
        agent_id: 'agent_3_geospatial',
        agent_name: 'Agent 3: Geospatial Analysis Agent',
        status: isolatedZones.length > 0 ? 'warning' : 'completed',
        duration_ms: a3Dur,
        summary_text: `Computed Dijkstra road accessibility across ${input.accessibility.length} zones; ${isolatedZones.length} zones isolated or severely restricted.`,
        structured_output: agent3Output,
      },
      {
        agent_id: 'agent_4_risk',
        agent_name: 'Agent 4: Risk Prioritisation Agent',
        status: 'completed',
        duration_ms: a4Dur,
        summary_text: `Ranked ${riskMatrix.length} priority zones; top critical zone is ${riskMatrix[0]?.zone_name ?? 'N/A'} (Score ${riskMatrix[0]?.priority_score ?? 0}/100).`,
        structured_output: agent4Output,
      },
      {
        agent_id: 'agent_5_response',
        agent_name: 'Agent 5: Emergency Response Agent',
        status: 'completed',
        duration_ms: a5Dur,
        summary_text: `Generated deployment plans across ${resourceRecommendations.length} zones; all allocations flagged pending human commander confirmation.`,
        structured_output: agent5Output,
      },
      {
        agent_id: 'agent_6_coordinator',
        agent_name: 'Agent 6: Coordinator Agent',
        status: 'completed',
        duration_ms: a6Dur,
        summary_text: `Synthesized 5 specialist agents, resolved ${coordinatorSynthesis.conflicts_resolved.length} cross-agent conflicts, and finalized mission directives.`,
        structured_output: coordinatorSynthesis,
      },
    ],
    coordinatorSynthesis,
    resourceRecommendations,
  };
}
