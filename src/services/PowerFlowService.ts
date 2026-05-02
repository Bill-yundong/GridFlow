import type { PowerNetwork, PowerFlowConfig, PowerFlowResult } from '../types';
import PowerFlowWorker from '../workers/powerFlow.worker?worker';

type ProgressCallback = (progress: number) => void;
type ResultCallback = (result: PowerFlowResult) => void;
type ErrorCallback = (error: string) => void;
type NetworkGeneratedCallback = (network: PowerNetwork) => void;

class PowerFlowService {
  private worker: Worker | null = null;
  private progressCallback: ProgressCallback | null = null;
  private resultCallback: ResultCallback | null = null;
  private errorCallback: ErrorCallback | null = null;
  private networkGeneratedCallback: NetworkGeneratedCallback | null = null;

  init(): void {
    if (this.worker) {
      return;
    }

    const worker = new PowerFlowWorker();
    this.worker = worker;

    worker.onmessage = (e) => {
      const message = e.data;
      
      switch (message.type) {
        case 'progress':
          this.progressCallback?.(message.progress as number);
          break;
        case 'result':
          this.resultCallback?.(message.result as PowerFlowResult);
          break;
        case 'error':
          this.errorCallback?.(message.error as string);
          break;
        case 'networkGenerated':
          this.networkGeneratedCallback?.(message.network as PowerNetwork);
          break;
      }
    };

    worker.onerror = (error) => {
      this.errorCallback?.(error.message);
    };
  }

  generateNetwork(nodeCount: number = 1000, seed?: number): Promise<PowerNetwork> {
    this.init();
    
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('Network generation timeout'));
      }, 10000);

      this.networkGeneratedCallback = (network) => {
        clearTimeout(timeoutId);
        resolve(network);
      };

      this.errorCallback = (error) => {
        clearTimeout(timeoutId);
        reject(new Error(error));
      };

      this.worker!.postMessage({
        type: 'generateNetwork',
        nodeCount,
        seed
      });
    });
  }

  calculate(
    network: PowerNetwork,
    config: PowerFlowConfig,
    onProgress?: ProgressCallback
  ): Promise<PowerFlowResult> {
    this.init();
    
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('Power flow calculation timeout'));
      }, 60000);

      this.progressCallback = onProgress || null;
      
      this.resultCallback = (result) => {
        clearTimeout(timeoutId);
        resolve(result);
      };

      this.errorCallback = (error) => {
        clearTimeout(timeoutId);
        reject(new Error(error));
      };

      this.worker!.postMessage({
        type: 'calculate',
        network,
        config
      });
    });
  }

  stop(): void {
    if (this.worker) {
      this.worker.postMessage({
        type: 'stop'
      });
    }
  }

  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}

export const powerFlowService = new PowerFlowService();
