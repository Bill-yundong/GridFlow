import { openDB, IDBPDatabase } from 'idb';
import type { HistoricalSnapshot, PowerNetwork, VoltageHeatmapData } from '../types';

const DB_NAME = 'GridFlowDB';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';

interface SnapshotRecord {
  id: string;
  timestamp: number;
  network: PowerNetwork;
  heatmapData: VoltageHeatmapData;
  perturbationType: string;
  description: string;
}

class IndexedDBService {
  private db: IDBPDatabase | null = null;

  async init(): Promise<void> {
    if (this.db) {
      return;
    }

    this.db = await openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, {
            keyPath: 'id'
          });
          store.createIndex('timestamp', 'timestamp', { unique: false });
          store.createIndex('perturbationType', 'perturbationType', { unique: false });
        }
      }
    });
  }

  async saveSnapshot(snapshot: HistoricalSnapshot): Promise<void> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const record: SnapshotRecord = {
      id: snapshot.id,
      timestamp: snapshot.timestamp,
      network: snapshot.network,
      heatmapData: snapshot.heatmapData,
      perturbationType: snapshot.perturbationType,
      description: snapshot.description
    };

    await this.db.put(STORE_NAME, record);
  }

  async getSnapshot(id: string): Promise<HistoricalSnapshot | null> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const record = await this.db.get(STORE_NAME, id);
    if (!record) {
      return null;
    }

    return this.mapRecordToSnapshot(record);
  }

  async getAllSnapshots(): Promise<HistoricalSnapshot[]> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const records = await this.db.getAll(STORE_NAME);
    return records.map(record => this.mapRecordToSnapshot(record));
  }

  async getSnapshotsByTimeRange(
    startTime: number,
    endTime: number
  ): Promise<HistoricalSnapshot[]> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const index = this.db.transaction(STORE_NAME).store.index('timestamp');
    const range = IDBKeyRange.bound(startTime, endTime);
    const records = await index.getAll(range);
    
    return records.map(record => this.mapRecordToSnapshot(record));
  }

  async deleteSnapshot(id: string): Promise<void> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    await this.db.delete(STORE_NAME, id);
  }

  async clearAllSnapshots(): Promise<void> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    await this.db.clear(STORE_NAME);
  }

  async getSnapshotCount(): Promise<number> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    return await this.db.count(STORE_NAME);
  }

  async getRecentSnapshots(limit: number = 10): Promise<HistoricalSnapshot[]> {
    await this.init();
    
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const index = this.db.transaction(STORE_NAME).store.index('timestamp');
    const records: SnapshotRecord[] = [];
    
    let cursor = await index.openCursor(null, 'prev');
    while (cursor && records.length < limit) {
      records.push(cursor.value);
      cursor = await cursor.continue();
    }
    
    return records.map(record => this.mapRecordToSnapshot(record));
  }

  private mapRecordToSnapshot(record: SnapshotRecord): HistoricalSnapshot {
    return {
      id: record.id,
      timestamp: record.timestamp,
      network: record.network,
      heatmapData: record.heatmapData,
      perturbationType: record.perturbationType,
      description: record.description
    };
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

export const indexedDBService = new IndexedDBService();
