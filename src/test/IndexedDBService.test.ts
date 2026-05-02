import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { indexedDBService } from '../services/IndexedDBService';
import type { HistoricalSnapshot, PowerNetwork, VoltageHeatmapData } from '../types';

describe('IndexedDBService', () => {
  const createMockSnapshot = (id: string, timestamp: number): HistoricalSnapshot => {
    const mockNetwork: PowerNetwork = {
      nodes: [
        { id: 'node_1', x: 100, y: 100, voltage: 1.0, load: 50, type: 'bus' },
        { id: 'node_2', x: 200, y: 200, voltage: 1.1, load: 100, type: 'generator' }
      ],
      lines: [
        { id: 'line_1', from: 'node_1', to: 'node_2', impedance: 0.1, powerFlow: 50 }
      ]
    };

    const mockHeatmapData: VoltageHeatmapData = {
      nodes: [
        { x: 100, y: 100, voltage: 220, load: 50 },
        { x: 200, y: 200, voltage: 242, load: -100 }
      ],
      minVoltage: 220,
      maxVoltage: 242,
      minLoad: -100,
      maxLoad: 50,
      timestamp
    };

    return {
      id,
      timestamp,
      network: mockNetwork,
      heatmapData: mockHeatmapData,
      perturbationType: 'test_perturbation',
      description: `Test snapshot ${id}`
    };
  };

  beforeEach(async () => {
    indexedDBService.close();
  });

  afterEach(async () => {
    try {
      await indexedDBService.clearAllSnapshots();
    } catch (e) {
      // Ignore if DB not initialized
    }
    indexedDBService.close();
  });

  describe('Service Initialization', () => {
    it('should initialize the database without errors', async () => {
      await expect(indexedDBService.init()).resolves.not.toThrow();
    });

    it('should be idempotent when initialized multiple times', async () => {
      await indexedDBService.init();
      await expect(indexedDBService.init()).resolves.not.toThrow();
    });
  });

  describe('Snapshot CRUD Operations', () => {
    it('should save a snapshot successfully', async () => {
      const snapshot = createMockSnapshot('test_snapshot_1', Date.now());
      await indexedDBService.saveSnapshot(snapshot);
      
      const saved = await indexedDBService.getSnapshot('test_snapshot_1');
      expect(saved).not.toBeNull();
      expect(saved?.id).toBe('test_snapshot_1');
    });

    it('should retrieve a snapshot by ID', async () => {
      const snapshot = createMockSnapshot('test_snapshot_2', Date.now());
      await indexedDBService.saveSnapshot(snapshot);
      
      const retrieved = await indexedDBService.getSnapshot('test_snapshot_2');
      expect(retrieved).toBeDefined();
      expect(retrieved?.description).toBe('Test snapshot test_snapshot_2');
    });

    it('should return null for non-existent snapshot', async () => {
      const result = await indexedDBService.getSnapshot('non_existent_id');
      expect(result).toBeNull();
    });

    it('should update an existing snapshot', async () => {
      const snapshot1 = createMockSnapshot('test_snapshot_3', Date.now());
      snapshot1.description = 'Original description';
      await indexedDBService.saveSnapshot(snapshot1);
      
      const snapshot2 = createMockSnapshot('test_snapshot_3', Date.now());
      snapshot2.description = 'Updated description';
      await indexedDBService.saveSnapshot(snapshot2);
      
      const updated = await indexedDBService.getSnapshot('test_snapshot_3');
      expect(updated?.description).toBe('Updated description');
    });

    it('should delete a snapshot', async () => {
      const snapshot = createMockSnapshot('test_snapshot_4', Date.now());
      await indexedDBService.saveSnapshot(snapshot);
      
      let saved = await indexedDBService.getSnapshot('test_snapshot_4');
      expect(saved).not.toBeNull();
      
      await indexedDBService.deleteSnapshot('test_snapshot_4');
      saved = await indexedDBService.getSnapshot('test_snapshot_4');
      expect(saved).toBeNull();
    });
  });

  describe('Bulk Operations', () => {
    it('should retrieve all snapshots', async () => {
      const now = Date.now();
      await indexedDBService.saveSnapshot(createMockSnapshot('bulk_1', now));
      await indexedDBService.saveSnapshot(createMockSnapshot('bulk_2', now + 1000));
      await indexedDBService.saveSnapshot(createMockSnapshot('bulk_3', now + 2000));
      
      const allSnapshots = await indexedDBService.getAllSnapshots();
      expect(allSnapshots.length).toBeGreaterThanOrEqual(3);
    });

    it('should get snapshot count', async () => {
      const now = Date.now();
      await indexedDBService.saveSnapshot(createMockSnapshot('count_1', now));
      await indexedDBService.saveSnapshot(createMockSnapshot('count_2', now + 1000));
      
      const count = await indexedDBService.getSnapshotCount();
      expect(count).toBeGreaterThanOrEqual(2);
    });

    it('should clear all snapshots', async () => {
      const now = Date.now();
      await indexedDBService.saveSnapshot(createMockSnapshot('clear_1', now));
      await indexedDBService.saveSnapshot(createMockSnapshot('clear_2', now + 1000));
      
      let count = await indexedDBService.getSnapshotCount();
      expect(count).toBeGreaterThan(0);
      
      await indexedDBService.clearAllSnapshots();
      count = await indexedDBService.getSnapshotCount();
      expect(count).toBe(0);
    });
  });

  describe('Query Operations', () => {
    it('should retrieve recent snapshots in correct order', async () => {
      const now = Date.now();
      await indexedDBService.saveSnapshot(createMockSnapshot('recent_1', now - 5000));
      await indexedDBService.saveSnapshot(createMockSnapshot('recent_2', now - 3000));
      await indexedDBService.saveSnapshot(createMockSnapshot('recent_3', now - 1000));
      
      const recent = await indexedDBService.getRecentSnapshots(2);
      expect(recent.length).toBe(2);
      expect(recent[0].timestamp).toBeGreaterThan(recent[1].timestamp);
    });

    it('should retrieve snapshots by time range', async () => {
      const now = Date.now();
      await indexedDBService.saveSnapshot(createMockSnapshot('range_1', now - 10000));
      await indexedDBService.saveSnapshot(createMockSnapshot('range_2', now - 5000));
      await indexedDBService.saveSnapshot(createMockSnapshot('range_3', now - 1000));
      
      const rangeStart = now - 6000;
      const rangeEnd = now - 4000;
      const rangeSnapshots = await indexedDBService.getSnapshotsByTimeRange(rangeStart, rangeEnd);
      
      expect(rangeSnapshots.length).toBeGreaterThanOrEqual(1);
      rangeSnapshots.forEach(snapshot => {
        expect(snapshot.timestamp).toBeGreaterThanOrEqual(rangeStart);
        expect(snapshot.timestamp).toBeLessThanOrEqual(rangeEnd);
      });
    });
  });

  describe('Data Integrity', () => {
    it('should preserve complex nested structures', async () => {
      const snapshot = createMockSnapshot('integrity_1', Date.now());
      await indexedDBService.saveSnapshot(snapshot);
      
      const retrieved = await indexedDBService.getSnapshot('integrity_1');
      
      expect(retrieved?.network.nodes.length).toBe(snapshot.network.nodes.length);
      expect(retrieved?.network.lines.length).toBe(snapshot.network.lines.length);
      expect(retrieved?.heatmapData.nodes.length).toBe(snapshot.heatmapData.nodes.length);
    });

    it('should preserve numeric values accurately', async () => {
      const snapshot = createMockSnapshot('numeric_1', Date.now());
      snapshot.network.nodes[0].voltage = 1.23456789;
      snapshot.network.nodes[0].load = 99.999;
      
      await indexedDBService.saveSnapshot(snapshot);
      const retrieved = await indexedDBService.getSnapshot('numeric_1');
      
      expect(retrieved?.network.nodes[0].voltage).toBeCloseTo(1.23456789, 5);
      expect(retrieved?.network.nodes[0].load).toBeCloseTo(99.999, 3);
    });
  });
});
