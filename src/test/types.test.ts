import { describe, it, expect } from 'vitest';
import type { 
  PowerNode, 
  PowerLine, 
  PowerNetwork, 
  VoltageHeatmapData, 
  PowerFlowConfig, 
  PowerFlowResult,
  HistoricalSnapshot 
} from '../types';

describe('Type Definitions', () => {
  describe('PowerNode Type', () => {
    it('should have all required properties', () => {
      const node: PowerNode = {
        id: 'node_1',
        x: 100,
        y: 200,
        voltage: 1.0,
        load: 50,
        type: 'bus'
      };
      
      expect(node.id).toBe('node_1');
      expect(node.x).toBe(100);
      expect(node.y).toBe(200);
      expect(node.voltage).toBe(1.0);
      expect(node.load).toBe(50);
      expect(node.type).toBe('bus');
    });

    it('should accept all valid node types', () => {
      const busNode: PowerNode = {
        id: 'bus_1',
        x: 0,
        y: 0,
        voltage: 1.0,
        load: 0,
        type: 'bus'
      };
      
      const genNode: PowerNode = {
        id: 'gen_1',
        x: 100,
        y: 100,
        voltage: 1.05,
        load: -100,
        type: 'generator'
      };
      
      const loadNode: PowerNode = {
        id: 'load_1',
        x: 200,
        y: 200,
        voltage: 0.98,
        load: 50,
        type: 'load'
      };
      
      expect(busNode.type).toBe('bus');
      expect(genNode.type).toBe('generator');
      expect(loadNode.type).toBe('load');
    });
  });

  describe('PowerLine Type', () => {
    it('should have all required properties', () => {
      const line: PowerLine = {
        id: 'line_1',
        from: 'node_1',
        to: 'node_2',
        impedance: 0.1,
        powerFlow: 50
      };
      
      expect(line.id).toBe('line_1');
      expect(line.from).toBe('node_1');
      expect(line.to).toBe('node_2');
      expect(line.impedance).toBe(0.1);
      expect(line.powerFlow).toBe(50);
    });
  });

  describe('PowerNetwork Type', () => {
    it('should properly structure nodes and lines', () => {
      const network: PowerNetwork = {
        nodes: [
          { id: 'n1', x: 0, y: 0, voltage: 1.0, load: 0, type: 'bus' },
          { id: 'n2', x: 100, y: 100, voltage: 1.0, load: 50, type: 'load' }
        ],
        lines: [
          { id: 'l1', from: 'n1', to: 'n2', impedance: 0.1, powerFlow: 0 }
        ]
      };
      
      expect(network.nodes.length).toBe(2);
      expect(network.lines.length).toBe(1);
      expect(network.nodes[0].id).toBe('n1');
      expect(network.lines[0].from).toBe('n1');
    });
  });

  describe('VoltageHeatmapData Type', () => {
    it('should contain heatmap visualization data', () => {
      const heatmap: VoltageHeatmapData = {
        nodes: [
          { x: 100, y: 100, voltage: 220, load: 50 },
          { x: 200, y: 200, voltage: 242, load: -100 }
        ],
        minVoltage: 200,
        maxVoltage: 250,
        minLoad: -150,
        maxLoad: 100,
        timestamp: Date.now()
      };
      
      expect(heatmap.nodes.length).toBe(2);
      expect(heatmap.minVoltage).toBe(200);
      expect(heatmap.maxVoltage).toBe(250);
      expect(heatmap.timestamp).toBeGreaterThan(0);
    });
  });

  describe('PowerFlowConfig Type', () => {
    it('should define calculation parameters', () => {
      const config: PowerFlowConfig = {
        maxIterations: 100,
        tolerance: 0.0001,
        baseVoltage: 220
      };
      
      expect(config.maxIterations).toBe(100);
      expect(config.tolerance).toBe(0.0001);
      expect(config.baseVoltage).toBe(220);
    });
  });

  describe('PowerFlowResult Type', () => {
    it('should represent successful calculation result', () => {
      const result: PowerFlowResult = {
        success: true,
        iterations: 15,
        nodes: [],
        lines: [],
        executionTime: 123.45
      };
      
      expect(result.success).toBe(true);
      expect(result.iterations).toBe(15);
      expect(result.executionTime).toBe(123.45);
      expect(result.error).toBeUndefined();
    });

    it('should represent failed calculation result', () => {
      const result: PowerFlowResult = {
        success: false,
        iterations: 100,
        nodes: [],
        lines: [],
        executionTime: 500,
        error: 'Did not converge'
      };
      
      expect(result.success).toBe(false);
      expect(result.error).toBe('Did not converge');
    });
  });

  describe('HistoricalSnapshot Type', () => {
    it('should capture complete state snapshot', () => {
      const snapshot: HistoricalSnapshot = {
        id: 'snapshot_123',
        timestamp: Date.now(),
        network: { nodes: [], lines: [] },
        heatmapData: {
          nodes: [],
          minVoltage: 0,
          maxVoltage: 1,
          minLoad: 0,
          maxLoad: 1,
          timestamp: Date.now()
        },
        perturbationType: 'load_increase',
        description: 'Test snapshot with increased load'
      };
      
      expect(snapshot.id).toBe('snapshot_123');
      expect(snapshot.perturbationType).toBe('load_increase');
      expect(snapshot.description).toBe('Test snapshot with increased load');
    });
  });
});

describe('Business Logic Validation', () => {
  describe('Node Type Semantics', () => {
    it('generator nodes should have negative load (power injection)', () => {
      const genNode: PowerNode = {
        id: 'gen_1',
        x: 100,
        y: 100,
        voltage: 1.05,
        load: -150,
        type: 'generator'
      };
      
      expect(genNode.type).toBe('generator');
      expect(genNode.load).toBeLessThan(0);
    });

    it('load nodes should have positive load (power consumption)', () => {
      const loadNode: PowerNode = {
        id: 'load_1',
        x: 200,
        y: 200,
        voltage: 0.98,
        load: 80,
        type: 'load'
      };
      
      expect(loadNode.type).toBe('load');
      expect(loadNode.load).toBeGreaterThan(0);
    });
  });

  describe('Network Topology Constraints', () => {
    it('lines should reference valid node IDs', () => {
      const validNetwork: PowerNetwork = {
        nodes: [
          { id: 'n1', x: 0, y: 0, voltage: 1.0, load: 0, type: 'bus' },
          { id: 'n2', x: 100, y: 100, voltage: 1.0, load: 0, type: 'bus' }
        ],
        lines: [
          { id: 'l1', from: 'n1', to: 'n2', impedance: 0.1, powerFlow: 0 }
        ]
      };
      
      const nodeIds = new Set(validNetwork.nodes.map(n => n.id));
      validNetwork.lines.forEach(line => {
        expect(nodeIds.has(line.from)).toBe(true);
        expect(nodeIds.has(line.to)).toBe(true);
      });
    });
  });

  describe('Calculation Result Validation', () => {
    it('successful results should have execution time', () => {
      const result: PowerFlowResult = {
        success: true,
        iterations: 25,
        nodes: [],
        lines: [],
        executionTime: 45.5
      };
      
      expect(result.success).toBe(true);
      expect(result.executionTime).toBeGreaterThan(0);
      expect(result.iterations).toBeGreaterThan(0);
    });

    it('failed results should have error message', () => {
      const result: PowerFlowResult = {
        success: false,
        iterations: 100,
        nodes: [],
        lines: [],
        executionTime: 200,
        error: 'Maximum iterations exceeded'
      };
      
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(typeof result.error).toBe('string');
    });
  });
});
