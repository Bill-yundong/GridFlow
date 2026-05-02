import React, { useState, useEffect, useCallback, useRef } from 'react';
import VoltageHeatmap from './components/VoltageHeatmap';
import { powerFlowService } from './services/PowerFlowService';
import { indexedDBService } from './services/IndexedDBService';
import type { 
  PowerNetwork, 
  VoltageHeatmapData, 
  PowerFlowConfig, 
  PowerFlowResult,
  HistoricalSnapshot 
} from './types';

const DEFAULT_CONFIG: PowerFlowConfig = {
  maxIterations: 100,
  tolerance: 0.0001,
  baseVoltage: 220
};

const NODE_COUNT = 1000;

const App: React.FC = () => {
  const [network, setNetwork] = useState<PowerNetwork | null>(null);
  const [heatmapData, setHeatmapData] = useState<VoltageHeatmapData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hoveredNode, setHoveredNode] = useState<{ x: number; y: number; voltage: number; load: number } | null>(null);
  const [selectedNode, setSelectedNode] = useState<{ x: number; y: number; voltage: number; load: number } | null>(null);
  const [visualizationMode, setVisualizationMode] = useState<'voltage' | 'load'>('voltage');
  const [showNodes, setShowNodes] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [snapshots, setSnapshots] = useState<HistoricalSnapshot[]>([]);
  const [statusMessage, setStatusMessage] = useState('就绪');
  const [nodeCount, setNodeCount] = useState(NODE_COUNT);
  
  const animationFrameRef = useRef<number | null>(null);
  const lastUpdateRef = useRef<number>(0);

  const convertToHeatmapData = useCallback((result: PowerFlowResult): VoltageHeatmapData => {
    const nodes = result.nodes.map(node => ({
      x: node.x,
      y: node.y,
      voltage: node.voltage,
      load: node.load
    }));

    const voltages = nodes.map(n => n.voltage);
    const loads = nodes.map(n => n.load);

    return {
      nodes,
      minVoltage: Math.min(...voltages),
      maxVoltage: Math.max(...voltages),
      minLoad: Math.min(...loads),
      maxLoad: Math.max(...loads),
      timestamp: Date.now()
    };
  }, []);

  const initializeNetwork = useCallback(async () => {
    setIsLoading(true);
    setStatusMessage('正在生成电网拓扑...');
    
    try {
      const generatedNetwork = await powerFlowService.generateNetwork(nodeCount, Date.now());
      setNetwork(generatedNetwork);
      setStatusMessage(`已生成 ${generatedNetwork.nodes.length} 个节点，${generatedNetwork.lines.length} 条线路`);
      
      const initialHeatmapData: VoltageHeatmapData = {
        nodes: generatedNetwork.nodes.map(node => ({
          x: node.x,
          y: node.y,
          voltage: node.voltage,
          load: node.load
        })),
        minVoltage: Math.min(...generatedNetwork.nodes.map(n => n.voltage)),
        maxVoltage: Math.max(...generatedNetwork.nodes.map(n => n.voltage)),
        minLoad: Math.min(...generatedNetwork.nodes.map(n => n.load)),
        maxLoad: Math.max(...generatedNetwork.nodes.map(n => n.load)),
        timestamp: Date.now()
      };
      setHeatmapData(initialHeatmapData);
      
    } catch (error) {
      setStatusMessage(`错误: ${(error as Error).message}`);
      console.error('Failed to generate network:', error);
    } finally {
      setIsLoading(false);
    }
  }, [nodeCount]);

  const calculatePowerFlow = useCallback(async () => {
    if (!network) return;
    
    setIsCalculating(true);
    setProgress(0);
    setStatusMessage('正在执行潮流计算...');
    
    try {
      const result = await powerFlowService.calculate(network, DEFAULT_CONFIG, (p) => {
        setProgress(p * 100);
      });
      
      if (result.success) {
        const newHeatmapData = convertToHeatmapData(result);
        setHeatmapData(newHeatmapData);
        setNetwork({
          nodes: result.nodes,
          lines: result.lines
        });
        setStatusMessage(`潮流计算完成，用时 ${result.executionTime.toFixed(2)}ms，迭代 ${result.iterations} 次`);
      } else {
        setStatusMessage(`计算失败: ${result.error || '未知错误'}`);
      }
      
    } catch (error) {
      setStatusMessage(`错误: ${(error as Error).message}`);
      console.error('Power flow calculation failed:', error);
    } finally {
      setIsCalculating(false);
      setProgress(0);
    }
  }, [network, convertToHeatmapData]);

  const applyPerturbation = useCallback(() => {
    if (!network) return;
    
    const newNetwork = JSON.parse(JSON.stringify(network)) as PowerNetwork;
    
    const loadNodes = newNetwork.nodes.filter(n => n.type === 'load' || n.type === 'bus');
    if (loadNodes.length > 0) {
      const randomNode = loadNodes[Math.floor(Math.random() * loadNodes.length)];
      const perturbation = (Math.random() - 0.5) * 100;
      randomNode.load += perturbation;
      randomNode.voltage *= (0.95 + Math.random() * 0.1);
    }
    
    const genNodes = newNetwork.nodes.filter(n => n.type === 'generator');
    if (genNodes.length > 0) {
      const randomGen = genNodes[Math.floor(Math.random() * genNodes.length)];
      randomGen.voltage *= (0.98 + Math.random() * 0.04);
    }
    
    setNetwork(newNetwork);
    setStatusMessage('已施加电网扰动，请重新计算潮流');
  }, [network]);

  const saveSnapshot = useCallback(async () => {
    if (!network || !heatmapData) return;
    
    const snapshot: HistoricalSnapshot = {
      id: `snapshot_${Date.now()}`,
      timestamp: Date.now(),
      network,
      heatmapData,
      perturbationType: `Perturbation at ${new Date().toLocaleTimeString()}`,
      description: `Snapshot with ${network.nodes.length} nodes, voltage range: ${heatmapData.minVoltage.toFixed(2)} - ${heatmapData.maxVoltage.toFixed(2)}`
    };
    
    try {
      await indexedDBService.saveSnapshot(snapshot);
      setStatusMessage(`快照已保存: ${snapshot.id}`);
      loadSnapshots();
    } catch (error) {
      setStatusMessage(`保存失败: ${(error as Error).message}`);
      console.error('Failed to save snapshot:', error);
    }
  }, [network, heatmapData]);

  const loadSnapshots = useCallback(async () => {
    try {
      const loadedSnapshots = await indexedDBService.getRecentSnapshots(10);
      setSnapshots(loadedSnapshots);
    } catch (error) {
      console.error('Failed to load snapshots:', error);
    }
  }, []);

  const loadSnapshot = useCallback((snapshot: HistoricalSnapshot) => {
    setNetwork(snapshot.network);
    setHeatmapData(snapshot.heatmapData);
    setStatusMessage(`已加载快照: ${snapshot.id}`);
  }, []);

  const deleteSnapshot = useCallback(async (snapshotId: string) => {
    try {
      await indexedDBService.deleteSnapshot(snapshotId);
      setStatusMessage(`快照已删除: ${snapshotId}`);
      loadSnapshots();
    } catch (error) {
      setStatusMessage(`删除失败: ${(error as Error).message}`);
      console.error('Failed to delete snapshot:', error);
    }
  }, [loadSnapshots]);

  const startDynamicSimulation = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
      setStatusMessage('动态模拟已停止');
      return;
    }

    const animate = (timestamp: number) => {
      if (timestamp - lastUpdateRef.current > 2000) {
        lastUpdateRef.current = timestamp;
        applyPerturbation();
        calculatePowerFlow();
      }
      
      animationFrameRef.current = requestAnimationFrame(animate);
    };

    setStatusMessage('动态模拟已启动，每2秒施加一次扰动');
    animationFrameRef.current = requestAnimationFrame(animate);
  }, [applyPerturbation, calculatePowerFlow]);

  useEffect(() => {
    initializeNetwork();
    loadSnapshots();
    
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      powerFlowService.terminate();
      indexedDBService.close();
    };
  }, []);

  return (
    <div style={{ 
      minHeight: '100vh', 
      background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
      color: '#e2e8f0',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    }}>
      <header style={{
        padding: '16px 32px',
        background: 'rgba(15, 23, 42, 0.9)',
        borderBottom: '1px solid #334155',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{
            width: '40px',
            height: '40px',
            background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '20px'
          }}>
            ⚡
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700 }}>GridFlow</h1>
            <p style={{ margin: 0, fontSize: '12px', color: '#94a3b8' }}>城市电网潮流实时安全监测平台</p>
          </div>
        </div>
        
        <div style={{
          padding: '8px 16px',
          background: isCalculating ? '#7c3aed' : isLoading ? '#d97706' : '#059669',
          borderRadius: '20px',
          fontSize: '13px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <span style={{
            width: '8px',
            height: '8px',
            background: isCalculating || isLoading ? '#ffffff' : '#22c55e',
            borderRadius: '50%',
            animation: isCalculating || isLoading ? 'pulse 1s infinite' : 'none'
          }} />
          {statusMessage}
          {isCalculating && <span style={{ fontSize: '12px' }}>{progress.toFixed(0)}%</span>}
        </div>
      </header>

      <div style={{ display: 'flex', height: 'calc(100vh - 73px)' }}>
        <aside style={{
          width: '280px',
          background: 'rgba(30, 41, 59, 0.8)',
          borderRight: '1px solid #334155',
          padding: '16px',
          overflowY: 'auto'
        }}>
          <div style={{ marginBottom: '24px' }}>
            <h3 style={{ 
              margin: '0 0 12px 0', 
              fontSize: '14px', 
              fontWeight: 600,
              color: '#94a3b8',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              控制
            </h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                onClick={initializeNetwork}
                disabled={isLoading || isCalculating}
                style={{
                  padding: '10px 16px',
                  background: '#3b82f6',
                  border: 'none',
                  borderRadius: '6px',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  opacity: (isLoading || isCalculating) ? 0.5 : 1,
                  transition: 'background 0.2s'
                }}
              >
                🔄 重新生成电网
              </button>
              
              <button
                onClick={calculatePowerFlow}
                disabled={isLoading || isCalculating || !network}
                style={{
                  padding: '10px 16px',
                  background: '#8b5cf6',
                  border: 'none',
                  borderRadius: '6px',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  opacity: (isLoading || isCalculating || !network) ? 0.5 : 1,
                  transition: 'background 0.2s'
                }}
              >
                ⚡ 计算潮流
              </button>
              
              <button
                onClick={applyPerturbation}
                disabled={!network}
                style={{
                  padding: '10px 16px',
                  background: '#d97706',
                  border: 'none',
                  borderRadius: '6px',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  opacity: !network ? 0.5 : 1,
                  transition: 'background 0.2s'
                }}
              >
                🎯 施加扰动
              </button>
              
              <button
                onClick={startDynamicSimulation}
                disabled={!network}
                style={{
                  padding: '10px 16px',
                  background: animationFrameRef.current ? '#dc2626' : '#059669',
                  border: 'none',
                  borderRadius: '6px',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  opacity: !network ? 0.5 : 1,
                  transition: 'background 0.2s'
                }}
              >
                {animationFrameRef.current ? '⏹ 停止模拟' : '▶ 开始动态模拟'}
              </button>
              
              <button
                onClick={saveSnapshot}
                disabled={!network || !heatmapData}
                style={{
                  padding: '10px 16px',
                  background: '#0891b2',
                  border: 'none',
                  borderRadius: '6px',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  opacity: (!network || !heatmapData) ? 0.5 : 1,
                  transition: 'background 0.2s'
                }}
              >
                💾 保存快照
              </button>
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <h3 style={{ 
              margin: '0 0 12px 0', 
              fontSize: '14px', 
              fontWeight: 600,
              color: '#94a3b8',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              可视化设置
            </h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '13px', color: '#cbd5e1' }}>显示模式</label>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    onClick={() => setVisualizationMode('voltage')}
                    style={{
                      padding: '6px 12px',
                      background: visualizationMode === 'voltage' ? '#3b82f6' : '#334155',
                      border: 'none',
                      borderRadius: '4px',
                      color: 'white',
                      fontSize: '12px',
                      cursor: 'pointer'
                    }}
                  >
                    电压
                  </button>
                  <button
                    onClick={() => setVisualizationMode('load')}
                    style={{
                      padding: '6px 12px',
                      background: visualizationMode === 'load' ? '#3b82f6' : '#334155',
                      border: 'none',
                      borderRadius: '4px',
                      color: 'white',
                      fontSize: '12px',
                      cursor: 'pointer'
                    }}
                  >
                    负荷
                  </button>
                </div>
              </div>
              
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                <input
                  type="checkbox"
                  checked={showHeatmap}
                  onChange={(e) => setShowHeatmap(e.target.checked)}
                  style={{ width: '16px', height: '16px' }}
                />
                显示热力图
              </label>
              
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                <input
                  type="checkbox"
                  checked={showNodes}
                  onChange={(e) => setShowNodes(e.target.checked)}
                  style={{ width: '16px', height: '16px' }}
                />
                显示节点
              </label>
              
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                <input
                  type="checkbox"
                  checked={showLines}
                  onChange={(e) => setShowLines(e.target.checked)}
                  style={{ width: '16px', height: '16px' }}
                />
                显示线路
              </label>
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <h3 style={{ 
              margin: '0 0 12px 0', 
              fontSize: '14px', 
              fontWeight: 600,
              color: '#94a3b8',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              网格设置
            </h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label style={{ fontSize: '13px', color: '#cbd5e1' }}>节点数量</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                {[500, 1000, 1500, 2000].map(count => (
                  <button
                    key={count}
                    onClick={() => setNodeCount(count)}
                    style={{
                      padding: '6px 12px',
                      background: nodeCount === count ? '#3b82f6' : '#334155',
                      border: 'none',
                      borderRadius: '4px',
                      color: 'white',
                      fontSize: '12px',
                      cursor: 'pointer'
                    }}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <h3 style={{ 
              margin: '0 0 12px 0', 
              fontSize: '14px', 
              fontWeight: 600,
              color: '#94a3b8',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              历史快照
            </h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {snapshots.length === 0 ? (
                <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
                  暂无保存的快照
                </p>
              ) : (
                snapshots.map(snapshot => (
                  <div
                    key={snapshot.id}
                    style={{
                      padding: '10px',
                      background: '#1e293b',
                      borderRadius: '6px',
                      border: '1px solid #334155'
                    }}
                  >
                    <p style={{ 
                      margin: '0 0 4px 0', 
                      fontSize: '12px', 
                      color: '#e2e8f0',
                      fontWeight: 500
                    }}>
                      {new Date(snapshot.timestamp).toLocaleString()}
                    </p>
                    <p style={{ margin: '0 0 8px 0', fontSize: '11px', color: '#94a3b8' }}>
                      {snapshot.description}
                    </p>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        onClick={() => loadSnapshot(snapshot)}
                        style={{
                          padding: '4px 8px',
                          background: '#059669',
                          border: 'none',
                          borderRadius: '4px',
                          color: 'white',
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                      >
                        加载
                      </button>
                      <button
                        onClick={() => deleteSnapshot(snapshot.id)}
                        style={{
                          padding: '4px 8px',
                          background: '#dc2626',
                          border: 'none',
                          borderRadius: '4px',
                          color: 'white',
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>

        <main style={{
          flex: 1,
          padding: '24px',
          display: 'flex',
          flexDirection: 'column'
        }}>
          <div style={{
            flex: 1,
            background: 'rgba(15, 23, 42, 0.6)',
            borderRadius: '12px',
            border: '1px solid #334155',
            overflow: 'hidden',
            position: 'relative'
          }}>
            {heatmapData ? (
              <VoltageHeatmap
                heatmapData={heatmapData}
                network={network || undefined}
                onNodeHover={setHoveredNode}
                onNodeClick={setSelectedNode}
                width={1000}
                height={800}
                showNodes={showNodes}
                showLines={showLines}
                showHeatmap={showHeatmap}
                visualizationMode={visualizationMode}
              />
            ) : (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                color: '#64748b',
                fontSize: '16px'
              }}>
                {isLoading ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
                    <div style={{
                      width: '48px',
                      height: '48px',
                      border: '3px solid #334155',
                      borderTopColor: '#3b82f6',
                      borderRadius: '50%',
                      animation: 'spin 1s linear infinite'
                    }} />
                    <span>正在生成电网拓扑...</span>
                  </div>
                ) : (
                  '等待数据加载...'
                )}
              </div>
            )}

            {(hoveredNode || selectedNode) && (
              <div style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                background: 'rgba(15, 23, 42, 0.95)',
                borderRadius: '8px',
                border: '1px solid #334155',
                padding: '16px',
                minWidth: '200px'
              }}>
                {hoveredNode && (
                  <div style={{ marginBottom: '12px' }}>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>
                      悬停节点
                    </h4>
                    <div style={{ fontSize: '12px', color: '#e2e8f0' }}>
                      <p style={{ margin: '4px 0' }}>电压: <span style={{ color: '#22d3ee' }}>{hoveredNode.voltage.toFixed(2)} V</span></p>
                      <p style={{ margin: '4px 0' }}>负荷: <span style={{ color: '#f59e0b' }}>{hoveredNode.load.toFixed(2)} MW</span></p>
                    </div>
                  </div>
                )}
                {selectedNode && (
                  <div>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>
                      选中节点
                    </h4>
                    <div style={{ fontSize: '12px', color: '#e2e8f0' }}>
                      <p style={{ margin: '4px 0' }}>电压: <span style={{ color: '#22d3ee' }}>{selectedNode.voltage.toFixed(2)} V</span></p>
                      <p style={{ margin: '4px 0' }}>负荷: <span style={{ color: '#f59e0b' }}>{selectedNode.load.toFixed(2)} MW</span></p>
                      <p style={{ margin: '4px 0', fontSize: '11px', color: '#64748b' }}>
                        位置: ({selectedNode.x.toFixed(0)}, {selectedNode.y.toFixed(0)})
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{
              position: 'absolute',
              bottom: '16px',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              background: 'rgba(15, 23, 42, 0.9)',
              padding: '12px 24px',
              borderRadius: '8px',
              border: '1px solid #334155'
            }}>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                {visualizationMode === 'voltage' ? '电压' : '负荷'}:
              </span>
              <div style={{
                width: '200px',
                height: '16px',
                background: 'linear-gradient(to right, #0000ff, #00ffff, #00ff00, #ffff00, #ff0000)',
                borderRadius: '4px'
              }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '200px', fontSize: '11px', color: '#94a3b8' }}>
                <span>{heatmapData ? (visualizationMode === 'voltage' ? heatmapData.minVoltage.toFixed(2) : heatmapData.minLoad.toFixed(2)) : '0'}</span>
                <span>{heatmapData ? (visualizationMode === 'voltage' ? heatmapData.maxVoltage.toFixed(2) : heatmapData.maxLoad.toFixed(2)) : '0'}</span>
              </div>
            </div>
          </div>

          <div style={{
            marginTop: '16px',
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '16px'
          }}>
            <div style={{
              padding: '16px',
              background: 'rgba(59, 130, 246, 0.1)',
              borderRadius: '8px',
              border: '1px solid rgba(59, 130, 246, 0.3)'
            }}>
              <p style={{ margin: '0 0 4px 0', fontSize: '12px', color: '#94a3b8' }}>节点数量</p>
              <p style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#60a5fa' }}>
                {network?.nodes.length || 0}
              </p>
            </div>
            
            <div style={{
              padding: '16px',
              background: 'rgba(139, 92, 246, 0.1)',
              borderRadius: '8px',
              border: '1px solid rgba(139, 92, 246, 0.3)'
            }}>
              <p style={{ margin: '0 0 4px 0', fontSize: '12px', color: '#94a3b8' }}>线路数量</p>
              <p style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#a78bfa' }}>
                {network?.lines.length || 0}
              </p>
            </div>
            
            <div style={{
              padding: '16px',
              background: 'rgba(34, 197, 94, 0.1)',
              borderRadius: '8px',
              border: '1px solid rgba(34, 197, 94, 0.3)'
            }}>
              <p style={{ margin: '0 0 4px 0', fontSize: '12px', color: '#94a3b8' }}>电压范围</p>
              <p style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#4ade80' }}>
                {heatmapData ? `${heatmapData.minVoltage.toFixed(1)} - ${heatmapData.maxVoltage.toFixed(1)}` : '-'}
              </p>
            </div>
            
            <div style={{
              padding: '16px',
              background: 'rgba(251, 191, 36, 0.1)',
              borderRadius: '8px',
              border: '1px solid rgba(251, 191, 36, 0.3)'
            }}>
              <p style={{ margin: '0 0 4px 0', fontSize: '12px', color: '#94a3b8' }}>保存的快照</p>
              <p style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#fbbf24' }}>
                {snapshots.length}
              </p>
            </div>
          </div>
        </main>
      </div>

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  );
};

export default App;
