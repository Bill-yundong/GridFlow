import type { PowerNetwork, PowerFlowConfig, PowerFlowResult, PowerNode, PowerLine } from '../types';

interface WorkerMessage {
  type: 'calculate' | 'generateNetwork' | 'stop';
  network?: PowerNetwork;
  config?: PowerFlowConfig;
  nodeCount?: number;
  seed?: number;
}

interface WorkerResponse {
  type: 'result' | 'progress' | 'error' | 'networkGenerated';
  result?: PowerFlowResult;
  progress?: number;
  error?: string;
  network?: PowerNetwork;
}

let isRunning = false;

const seededRandom = (seed: number) => {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

const generateNetwork = (nodeCount: number, seed: number = Date.now()): PowerNetwork => {
  const nodes: PowerNode[] = [];
  const lines: PowerLine[] = [];
  
  const gridSize = Math.ceil(Math.sqrt(nodeCount));
  let nodeIndex = 0;
  
  for (let row = 0; row < gridSize && nodeIndex < nodeCount; row++) {
    for (let col = 0; col < gridSize && nodeIndex < nodeCount; col++) {
      const localSeed = seed + nodeIndex;
      const x = (col / (gridSize - 1 || 1)) * 900 + 50 + (seededRandom(localSeed) - 0.5) * 30;
      const y = (row / (gridSize - 1 || 1)) * 700 + 50 + (seededRandom(localSeed + 1) - 0.5) * 30;
      
      let type: PowerNode['type'] = 'bus';
      if (nodeIndex === 0 || seededRandom(localSeed + 2) > 0.85) {
        type = 'generator';
      } else if (seededRandom(localSeed + 3) > 0.7) {
        type = 'load';
      }
      
      const baseVoltage = 1.0;
      const voltageVariation = (seededRandom(localSeed + 4) - 0.5) * 0.1;
      
      nodes.push({
        id: `node_${nodeIndex}`,
        x,
        y,
        voltage: baseVoltage + voltageVariation,
        load: type === 'load' ? seededRandom(localSeed + 5) * 150 + 50 : 
              type === 'generator' ? -(seededRandom(localSeed + 6) * 200 + 100) : 
              (seededRandom(localSeed + 7) - 0.5) * 20,
        type
      });
      
      nodeIndex++;
    }
  }
  
  let lineIndex = 0;
  for (let i = 0; i < nodes.length; i++) {
    const neighbors: number[] = [];
    
    if (i + 1 < nodes.length && (i + 1) % gridSize !== 0) {
      neighbors.push(i + 1);
    }
    if (i + gridSize < nodes.length) {
      neighbors.push(i + gridSize);
    }
    if (seededRandom(seed + i * 100 + 10) > 0.7 && i + 2 < nodes.length) {
      neighbors.push(Math.min(i + 2, nodes.length - 1));
    }
    if (seededRandom(seed + i * 100 + 20) > 0.8 && i + gridSize + 1 < nodes.length) {
      neighbors.push(i + gridSize + 1);
    }
    
    for (const neighbor of neighbors) {
      const exists = lines.some(l => 
        (l.from === nodes[i].id && l.to === nodes[neighbor].id) ||
        (l.from === nodes[neighbor].id && l.to === nodes[i].id)
      );
      
      if (!exists) {
        lines.push({
          id: `line_${lineIndex++}`,
          from: nodes[i].id,
          to: nodes[neighbor].id,
          impedance: seededRandom(seed + lineIndex * 10) * 0.1 + 0.01,
          powerFlow: 0
        });
      }
    }
  }
  
  return { nodes, lines };
};

interface Complex {
  re: number;
  im: number;
}

const complexAdd = (a: Complex, b: Complex): Complex => ({
  re: a.re + b.re,
  im: a.im + b.im
});

const complexSub = (a: Complex, b: Complex): Complex => ({
  re: a.re - b.re,
  im: a.im - b.im
});

const complexMul = (a: Complex, b: Complex): Complex => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re
});

const complexMag = (a: Complex): number => 
  Math.sqrt(a.re * a.re + a.im * a.im);

const complexPhase = (a: Complex): number => 
  Math.atan2(a.im, a.re);

const polarToComplex = (mag: number, angle: number): Complex => ({
  re: mag * Math.cos(angle),
  im: mag * Math.sin(angle)
});

const calculatePowerFlow = (network: PowerNetwork, config: PowerFlowConfig): PowerFlowResult => {
  const startTime = performance.now();
  const nodes = JSON.parse(JSON.stringify(network.nodes)) as PowerNode[];
  const lines = JSON.parse(JSON.stringify(network.lines)) as PowerLine[];
  
  const nodeMap = new Map<string, number>();
  nodes.forEach((node, index) => nodeMap.set(node.id, index));
  
  const n = nodes.length;
  const generatorIndices = nodes.map((node, idx) => node.type === 'generator' ? idx : -1).filter(i => i >= 0);
  
  if (generatorIndices.length === 0) {
    return {
      success: false,
      iterations: 0,
      nodes,
      lines,
      executionTime: performance.now() - startTime,
      error: 'No slack bus (generator) found'
    };
  }
  
  const slackIndex = generatorIndices[0];
  const pvIndices = generatorIndices.slice(1);
  const tolerance = config.tolerance || 1e-3;
  const maxIterations = config.maxIterations || 200;
  const baseVoltage = config.baseVoltage;
  
  const V: Complex[] = [];
  const S_specified: Complex[] = [];
  const V_specified: number[] = [];
  
  const basePower = 100;
  
  for (let i = 0; i < n; i++) {
    const node = nodes[i];
    const P_pu = -node.load / basePower;
    
    if (i === slackIndex) {
      V.push(polarToComplex(1.0, 0));
      S_specified.push({ re: 0, im: 0 });
      V_specified.push(1.0);
    } else if (pvIndices.includes(i)) {
      V.push(polarToComplex(node.voltage, 0));
      S_specified.push({ re: P_pu, im: 0 });
      V_specified.push(node.voltage);
    } else {
      V.push(polarToComplex(node.voltage, 0));
      const Q_pu = P_pu * 0.3;
      S_specified.push({ re: P_pu, im: Q_pu });
      V_specified.push(node.voltage);
    }
  }
  
  const Ybus = buildYbus(nodes, lines, nodeMap);
  
  let iteration = 0;
  let maxMismatch = Infinity;
  let converged = false;
  
  while (iteration < maxIterations && !converged) {
    if (!isRunning) break;
    
    maxMismatch = 0;
    
    const postMessageProgress = () => {
      try {
        self.postMessage({
          type: 'progress',
          progress: (iteration + 1) / maxIterations
        } as WorkerResponse);
      } catch (e) {
        // ignore
      }
    };
    
    if (iteration % 10 === 0) {
      postMessageProgress();
    }
    
    for (let i = 0; i < n; i++) {
      if (i === slackIndex) continue;
      
      let sum: Complex = { re: 0, im: 0 };
      
      for (let j = 0; j < n; j++) {
        const Y_ij = Ybus[i][j];
        const V_j = V[j];
        sum = complexAdd(sum, complexMul(Y_ij, V_j));
      }
      
      const I_i = sum;
      const S_calc = complexMul(V[i], { re: I_i.re, im: -I_i.im });
      
      if (pvIndices.includes(i)) {
        const deltaP = S_specified[i].re - S_calc.re;
        
        if (Math.abs(deltaP) > maxMismatch) {
          maxMismatch = Math.abs(deltaP);
        }
        
        const angle_i = complexPhase(V[i]);
        const mag_i = V_specified[i];
        
        const dTheta = deltaP * 0.5;
        const newAngle = angle_i + dTheta;
        
        V[i] = polarToComplex(mag_i, newAngle);
        
      } else {
        const deltaP = S_specified[i].re - S_calc.re;
        const deltaQ = S_specified[i].im - S_calc.im;
        
        maxMismatch = Math.max(maxMismatch, Math.abs(deltaP), Math.abs(deltaQ));
        
        const mag_i = complexMag(V[i]);
        const angle_i = complexPhase(V[i]);
        
        const dTheta = deltaP * 0.3;
        const dMag = (deltaQ / mag_i) * 0.2;
        
        const newMag = Math.max(0.9, Math.min(1.1, mag_i + dMag));
        const newAngle = angle_i + dTheta;
        
        V[i] = polarToComplex(newMag, newAngle);
      }
    }
    
    if (maxMismatch < tolerance) {
      converged = true;
    }
    
    iteration++;
  }
  
  for (let i = 0; i < n; i++) {
    const node = nodes[i];
    const V_mag = complexMag(V[i]);
    node.voltage = V_mag * baseVoltage;
    
    if (i === slackIndex) {
      let sum: Complex = { re: 0, im: 0 };
      for (let j = 0; j < n; j++) {
        sum = complexAdd(sum, complexMul(Ybus[i][j], V[j]));
      }
      const S_slack = complexMul(V[i], { re: sum.re, im: -sum.im });
      node.load = -S_slack.re * basePower;
    }
  }
  
  lines.forEach(line => {
    const fromIdx = nodeMap.get(line.from)!;
    const toIdx = nodeMap.get(line.to)!;
    
    const V_from = V[fromIdx];
    const V_to = V[toIdx];
    const Y_ij = Ybus[fromIdx][toIdx];
    
    const I_ij = complexMul(Y_ij, complexSub(V_from, V_to));
    const S_ij = complexMul(V_from, { re: I_ij.re, im: -I_ij.im });
    
    line.powerFlow = S_ij.re * basePower;
  });
  
  return {
    success: isRunning && converged,
    iterations: iteration,
    nodes,
    lines,
    executionTime: performance.now() - startTime,
    error: !isRunning ? 'Calculation stopped' : 
           !converged ? `Did not converge after ${maxIterations} iterations. Max mismatch: ${maxMismatch.toExponential(4)}` : 
           undefined
  };
};

const buildYbus = (
  nodes: PowerNode[],
  lines: PowerLine[],
  nodeMap: Map<string, number>
): { re: number; im: number }[][] => {
  const n = nodes.length;
  const Ybus: { re: number; im: number }[][] = Array(n).fill(null).map(() => 
    Array(n).fill(null).map(() => ({ re: 0, im: 0 }))
  );
  
  lines.forEach(line => {
    const i = nodeMap.get(line.from)!;
    const j = nodeMap.get(line.to)!;
    
    const r = line.impedance;
    const x = r * 0.5;
    const z = Math.sqrt(r * r + x * x);
    const y_re = r / (z * z);
    const y_im = -x / (z * z);
    
    Ybus[i][j].re -= y_re;
    Ybus[i][j].im -= y_im;
    Ybus[j][i].re -= y_re;
    Ybus[j][i].im -= y_im;
    
    const b_shunt = 0.01;
    Ybus[i][i].re += y_re;
    Ybus[i][i].im += y_im + b_shunt / 2;
    Ybus[j][j].re += y_re;
    Ybus[j][j].im += y_im + b_shunt / 2;
  });
  
  return Ybus;
};

self.onmessage = (e: MessageEvent<WorkerMessage>) => {
  const message = e.data;
  
  switch (message.type) {
    case 'generateNetwork':
      isRunning = true;
      const network = generateNetwork(message.nodeCount || 1000, message.seed || Date.now());
      self.postMessage({
        type: 'networkGenerated',
        network
      } as WorkerResponse);
      break;
      
    case 'calculate':
      if (!message.network || !message.config) {
        self.postMessage({
          type: 'error',
          error: 'Missing network or config'
        } as WorkerResponse);
        return;
      }
      
      isRunning = true;
      
      try {
        const result = calculatePowerFlow(message.network, message.config);
        self.postMessage({
          type: 'result',
          result
        } as WorkerResponse);
      } catch (error) {
        self.postMessage({
          type: 'error',
          error: (error as Error).message
        } as WorkerResponse);
      }
      break;
      
    case 'stop':
      isRunning = false;
      break;
  }
};
