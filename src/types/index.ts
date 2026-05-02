export interface PowerNode {
  id: string;
  x: number;
  y: number;
  voltage: number;
  load: number;
  type: 'bus' | 'generator' | 'load';
}

export interface PowerLine {
  id: string;
  from: string;
  to: string;
  impedance: number;
  powerFlow: number;
}

export interface PowerNetwork {
  nodes: PowerNode[];
  lines: PowerLine[];
}

export interface VoltageHeatmapData {
  nodes: { x: number; y: number; voltage: number; load: number }[];
  minVoltage: number;
  maxVoltage: number;
  minLoad: number;
  maxLoad: number;
  timestamp: number;
}

export interface PowerFlowResult {
  success: boolean;
  iterations: number;
  nodes: PowerNode[];
  lines: PowerLine[];
  executionTime: number;
  error?: string;
}

export interface PowerFlowConfig {
  maxIterations: number;
  tolerance: number;
  baseVoltage: number;
}

export interface HistoricalSnapshot {
  id: string;
  timestamp: number;
  network: PowerNetwork;
  heatmapData: VoltageHeatmapData;
  perturbationType: string;
  description: string;
}
