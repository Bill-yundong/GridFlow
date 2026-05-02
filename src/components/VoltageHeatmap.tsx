import React, { useEffect, useRef, useCallback } from 'react';
import type { VoltageHeatmapData, PowerNetwork } from '../types';

interface VoltageHeatmapProps {
  heatmapData?: VoltageHeatmapData;
  network?: PowerNetwork;
  onNodeHover?: (nodeData: { x: number; y: number; voltage: number; load: number } | null) => void;
  onNodeClick?: (nodeData: { x: number; y: number; voltage: number; load: number }) => void;
  width?: number;
  height?: number;
  showNodes?: boolean;
  showLines?: boolean;
  showHeatmap?: boolean;
  visualizationMode?: 'voltage' | 'load' | 'combined';
}

const vertexShaderSource = `
  attribute vec2 a_position;
  attribute float a_value;
  
  uniform mat4 u_projection;
  uniform float u_minValue;
  uniform float u_maxValue;
  
  varying float v_value;
  varying vec2 v_position;
  
  void main() {
    gl_Position = u_projection * vec4(a_position, 0.0, 1.0);
    v_value = a_value;
    v_position = a_position;
    gl_PointSize = 8.0;
  }
`;

const fragmentShaderSource = `
  precision mediump float;
  
  varying float v_value;
  varying vec2 v_position;
  
  uniform float u_minValue;
  uniform float u_maxValue;
  
  vec3 getColor(float value) {
    float t = (value - u_minValue) / (u_maxValue - u_minValue);
    t = clamp(t, 0.0, 1.0);
    
    vec3 color0 = vec3(0.0, 0.0, 1.0);
    vec3 color1 = vec3(0.0, 1.0, 1.0);
    vec3 color2 = vec3(0.0, 1.0, 0.0);
    vec3 color3 = vec3(1.0, 1.0, 0.0);
    vec3 color4 = vec3(1.0, 0.0, 0.0);
    
    if (t < 0.25) {
      return mix(color0, color1, t * 4.0);
    } else if (t < 0.5) {
      return mix(color1, color2, (t - 0.25) * 4.0);
    } else if (t < 0.75) {
      return mix(color2, color3, (t - 0.5) * 4.0);
    } else {
      return mix(color3, color4, (t - 0.75) * 4.0);
    }
  }
  
  void main() {
    vec3 color = getColor(v_value);
    
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) {
      discard;
    }
    
    float alpha = 1.0 - smoothstep(0.3, 0.5, dist);
    
    gl_FragColor = vec4(color, alpha * 0.8);
  }
`;

const lineVertexShaderSource = `
  attribute vec2 a_position;
  
  uniform mat4 u_projection;
  
  void main() {
    gl_Position = u_projection * vec4(a_position, 0.0, 1.0);
  }
`;

const lineFragmentShaderSource = `
  precision mediump float;
  
  uniform vec4 u_color;
  
  void main() {
    gl_FragColor = u_color;
  }
`;

const heatmapVertexShaderSource = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  
  uniform mat4 u_projection;
  
  varying vec2 v_texCoord;
  
  void main() {
    gl_Position = u_projection * vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
  }
`;

const heatmapFragmentShaderSource = `
  precision mediump float;
  
  varying vec2 v_texCoord;
  
  uniform sampler2D u_texture;
  uniform float u_alpha;
  
  void main() {
    vec4 color = texture2D(u_texture, v_texCoord);
    gl_FragColor = vec4(color.rgb, color.a * u_alpha);
  }
`;

const VoltageHeatmap: React.FC<VoltageHeatmapProps> = ({
  heatmapData,
  network,
  onNodeHover,
  onNodeClick,
  width = 1000,
  height = 800,
  showNodes = true,
  showLines = true,
  showHeatmap = true,
  visualizationMode = 'voltage'
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<WebGLRenderingContext | null>(null);
  const nodeProgramRef = useRef<WebGLProgram | null>(null);
  const lineProgramRef = useRef<WebGLProgram | null>(null);
  const heatmapProgramRef = useRef<WebGLProgram | null>(null);
  const nodeDataRef = useRef<Float32Array | null>(null);
  const lineDataRef = useRef<Float32Array | null>(null);
  const heatmapTextureRef = useRef<WebGLTexture | null>(null);
  const animationRef = useRef<number | null>(null);
  const hoveredNodeRef = useRef<{ x: number; y: number; voltage: number; load: number } | null>(null);

  const initWebGL = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true
    });
    
    if (!gl) {
      console.error('WebGL is not supported');
      return;
    }

    glRef.current = gl;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const createProgram = (vertexSource: string, fragmentSource: string): WebGLProgram | null => {
      const vertexShader = gl.createShader(gl.VERTEX_SHADER);
      const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
      
      if (!vertexShader || !fragmentShader) return null;
      
      gl.shaderSource(vertexShader, vertexSource);
      gl.compileShader(vertexShader);
      
      if (!gl.getShaderParameter(vertexShader, gl.COMPILE_STATUS)) {
        console.error('Vertex shader error:', gl.getShaderInfoLog(vertexShader));
        return null;
      }
      
      gl.shaderSource(fragmentShader, fragmentSource);
      gl.compileShader(fragmentShader);
      
      if (!gl.getShaderParameter(fragmentShader, gl.COMPILE_STATUS)) {
        console.error('Fragment shader error:', gl.getShaderInfoLog(fragmentShader));
        return null;
      }
      
      const program = gl.createProgram();
      if (!program) return null;
      
      gl.attachShader(program, vertexShader);
      gl.attachShader(program, fragmentShader);
      gl.linkProgram(program);
      
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.error('Program link error:', gl.getProgramInfoLog(program));
        return null;
      }
      
      return program;
    };

    nodeProgramRef.current = createProgram(vertexShaderSource, fragmentShaderSource);
    lineProgramRef.current = createProgram(lineVertexShaderSource, lineFragmentShaderSource);
    heatmapProgramRef.current = createProgram(heatmapVertexShaderSource, heatmapFragmentShaderSource);

    const texture = gl.createTexture();
    if (texture) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      heatmapTextureRef.current = texture;
    }
  }, []);

  const createOrthographicMatrix = useCallback((
    left: number,
    right: number,
    bottom: number,
    top: number,
    near: number,
    far: number
  ): Float32Array => {
    const matrix = new Float32Array(16);
    matrix[0] = 2 / (right - left);
    matrix[1] = 0;
    matrix[2] = 0;
    matrix[3] = 0;
    matrix[4] = 0;
    matrix[5] = 2 / (top - bottom);
    matrix[6] = 0;
    matrix[7] = 0;
    matrix[8] = 0;
    matrix[9] = 0;
    matrix[10] = -2 / (far - near);
    matrix[11] = 0;
    matrix[12] = -(right + left) / (right - left);
    matrix[13] = -(top + bottom) / (top - bottom);
    matrix[14] = -(far + near) / (far - near);
    matrix[15] = 1;
    return matrix;
  }, []);

  const updateHeatmapTexture = useCallback((data: VoltageHeatmapData) => {
    const gl = glRef.current;
    const texture = heatmapTextureRef.current;
    
    if (!gl || !texture) return;

    const textureWidth = 256;
    const textureHeight = 256;
    const pixels = new Uint8Array(textureWidth * textureHeight * 4);

    const getColor = (value: number, minVal: number, maxVal: number): [number, number, number] => {
      const t = Math.max(0, Math.min(1, (value - minVal) / (maxVal - minVal || 1)));
      
      if (t < 0.25) {
        return [0, 0, Math.floor(255 * (1 - t * 4))];
      } else if (t < 0.5) {
        return [0, Math.floor(255 * ((t - 0.25) * 4)), Math.floor(255 * (1 - (t - 0.25) * 4))];
      } else if (t < 0.75) {
        return [Math.floor(255 * ((t - 0.5) * 4)), 255, 0];
      } else {
        return [255, Math.floor(255 * (1 - (t - 0.75) * 4)), 0];
      }
    };

    const minValue = visualizationMode === 'voltage' ? data.minVoltage : data.minLoad;
    const maxValue = visualizationMode === 'voltage' ? data.maxVoltage : data.maxLoad;

    for (let y = 0; y < textureHeight; y++) {
      for (let x = 0; x < textureWidth; x++) {
        const worldX = (x / textureWidth) * width;
        const worldY = (y / textureHeight) * height;
        
        let closestValue = minValue;
        let minDistance = Infinity;
        
        for (const node of data.nodes) {
          const dx = node.x - worldX;
          const dy = node.y - worldY;
          const distance = Math.sqrt(dx * dx + dy * dy);
          
          if (distance < minDistance) {
            minDistance = distance;
            closestValue = visualizationMode === 'voltage' ? node.voltage : node.load;
          }
        }
        
        const [r, g, b] = getColor(closestValue, minValue, maxValue);
        const alpha = minDistance < 50 ? Math.floor(255 * (1 - minDistance / 50)) : 0;
        
        const idx = (y * textureWidth + x) * 4;
        pixels[idx] = r;
        pixels[idx + 1] = g;
        pixels[idx + 2] = b;
        pixels[idx + 3] = Math.min(200, Math.max(50, alpha));
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      textureWidth,
      textureHeight,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels
    );
  }, [width, height, visualizationMode]);

  const render = useCallback(() => {
    const gl = glRef.current;
    const nodeProgram = nodeProgramRef.current;
    const lineProgram = lineProgramRef.current;
    const heatmapProgram = heatmapProgramRef.current;
    
    if (!gl || !nodeProgram || !heatmapData) return;

    gl.viewport(0, 0, width, height);
    gl.clearColor(0.05, 0.08, 0.12, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const projection = createOrthographicMatrix(0, width, height, 0, -1, 1);

    if (showHeatmap && heatmapTextureRef.current && heatmapProgram) {
      updateHeatmapTexture(heatmapData);
      
      gl.useProgram(heatmapProgram);
      
      const positionBuffer = gl.createBuffer();
      const texCoordBuffer = gl.createBuffer();
      
      if (positionBuffer && texCoordBuffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
          0, 0,
          width, 0,
          width, height,
          0, 0,
          width, height,
          0, height
        ]), gl.STATIC_DRAW);
        
        const positionLoc = gl.getAttribLocation(heatmapProgram, 'a_position');
        gl.enableVertexAttribArray(positionLoc);
        gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
          0, 0,
          1, 0,
          1, 1,
          0, 0,
          1, 1,
          0, 1
        ]), gl.STATIC_DRAW);
        
        const texCoordLoc = gl.getAttribLocation(heatmapProgram, 'a_texCoord');
        gl.enableVertexAttribArray(texCoordLoc);
        gl.vertexAttribPointer(texCoordLoc, 2, gl.FLOAT, false, 0, 0);
        
        const projectionLoc = gl.getUniformLocation(heatmapProgram, 'u_projection');
        gl.uniformMatrix4fv(projectionLoc, false, projection);
        
        const alphaLoc = gl.getUniformLocation(heatmapProgram, 'u_alpha');
        gl.uniform1f(alphaLoc, 0.6);
        
        const textureLoc = gl.getUniformLocation(heatmapProgram, 'u_texture');
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, heatmapTextureRef.current);
        gl.uniform1i(textureLoc, 0);
        
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }

    if (showLines && network && lineProgram) {
      gl.useProgram(lineProgram);
      
      const lineCount = network.lines.length;
      const linePositions = new Float32Array(lineCount * 4);
      
      const nodeMap = new Map(network.nodes.map(node => [node.id, node]));
      
      for (let i = 0; i < lineCount; i++) {
        const line = network.lines[i];
        const fromNode = nodeMap.get(line.from);
        const toNode = nodeMap.get(line.to);
        
        if (fromNode && toNode) {
          linePositions[i * 4] = fromNode.x;
          linePositions[i * 4 + 1] = fromNode.y;
          linePositions[i * 4 + 2] = toNode.x;
          linePositions[i * 4 + 3] = toNode.y;
        }
      }
      
      lineDataRef.current = linePositions;
      
      const positionBuffer = gl.createBuffer();
      if (positionBuffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, linePositions, gl.DYNAMIC_DRAW);
        
        const positionLoc = gl.getAttribLocation(lineProgram, 'a_position');
        gl.enableVertexAttribArray(positionLoc);
        gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);
        
        const projectionLoc = gl.getUniformLocation(lineProgram, 'u_projection');
        gl.uniformMatrix4fv(projectionLoc, false, projection);
        
        const colorLoc = gl.getUniformLocation(lineProgram, 'u_color');
        gl.uniform4f(colorLoc, 0.3, 0.5, 0.7, 0.5);
        
        gl.lineWidth(1.0);
        gl.drawArrays(gl.LINES, 0, lineCount * 2);
      }
    }

    if (showNodes && heatmapData.nodes.length > 0) {
      gl.useProgram(nodeProgram);
      
      const nodeCount = heatmapData.nodes.length;
      const vertexData = new Float32Array(nodeCount * 3);
      
      const minValue = visualizationMode === 'voltage' ? heatmapData.minVoltage : heatmapData.minLoad;
      const maxValue = visualizationMode === 'voltage' ? heatmapData.maxVoltage : heatmapData.maxLoad;
      
      for (let i = 0; i < nodeCount; i++) {
        const node = heatmapData.nodes[i];
        vertexData[i * 3] = node.x;
        vertexData[i * 3 + 1] = node.y;
        vertexData[i * 3 + 2] = visualizationMode === 'voltage' ? node.voltage : node.load;
      }
      
      nodeDataRef.current = vertexData;
      
      const positionBuffer = gl.createBuffer();
      if (positionBuffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.DYNAMIC_DRAW);
        
        const positionLoc = gl.getAttribLocation(nodeProgram, 'a_position');
        const valueLoc = gl.getAttribLocation(nodeProgram, 'a_value');
        
        gl.enableVertexAttribArray(positionLoc);
        gl.enableVertexAttribArray(valueLoc);
        
        const stride = 3 * Float32Array.BYTES_PER_ELEMENT;
        gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, stride, 0);
        gl.vertexAttribPointer(valueLoc, 1, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
        
        const projectionLoc = gl.getUniformLocation(nodeProgram, 'u_projection');
        const minValueLoc = gl.getUniformLocation(nodeProgram, 'u_minValue');
        const maxValueLoc = gl.getUniformLocation(nodeProgram, 'u_maxValue');
        
        gl.uniformMatrix4fv(projectionLoc, false, projection);
        gl.uniform1f(minValueLoc, minValue);
        gl.uniform1f(maxValueLoc, maxValue);
        
        gl.drawArrays(gl.POINTS, 0, nodeCount);
      }
    }
  }, [
    heatmapData,
    network,
    width,
    height,
    showNodes,
    showLines,
    showHeatmap,
    visualizationMode,
    createOrthographicMatrix,
    updateHeatmapTexture
  ]);

  const handleMouseMove = useCallback((event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !heatmapData || !onNodeHover) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = width / rect.width;
    const scaleY = height / rect.height;
    
    const x = (event.clientX - rect.left) * scaleX;
    const y = (event.clientY - rect.top) * scaleY;

    let closestNode: typeof hoveredNodeRef.current = null;
    let minDistance = 20;

    for (const node of heatmapData.nodes) {
      const dx = node.x - x;
      const dy = node.y - y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < minDistance) {
        minDistance = distance;
        closestNode = node;
      }
    }

    if (closestNode !== hoveredNodeRef.current) {
      hoveredNodeRef.current = closestNode;
      onNodeHover(closestNode);
    }
  }, [heatmapData, onNodeHover, width, height]);

  const handleClick = useCallback((event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !heatmapData || !onNodeClick) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = width / rect.width;
    const scaleY = height / rect.height;
    
    const x = (event.clientX - rect.left) * scaleX;
    const y = (event.clientY - rect.top) * scaleY;

    let closestNode: typeof hoveredNodeRef.current = null;
    let minDistance = 20;

    for (const node of heatmapData.nodes) {
      const dx = node.x - x;
      const dy = node.y - y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < minDistance) {
        minDistance = distance;
        closestNode = node;
      }
    }

    if (closestNode) {
      onNodeClick(closestNode);
    }
  }, [heatmapData, onNodeClick, width, height]);

  useEffect(() => {
    initWebGL();
    return () => {
      const gl = glRef.current;
      if (gl) {
        if (heatmapTextureRef.current) {
          gl.deleteTexture(heatmapTextureRef.current);
        }
        if (nodeProgramRef.current) {
          gl.deleteProgram(nodeProgramRef.current);
        }
        if (lineProgramRef.current) {
          gl.deleteProgram(lineProgramRef.current);
        }
        if (heatmapProgramRef.current) {
          gl.deleteProgram(heatmapProgramRef.current);
        }
      }
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [initWebGL]);

  useEffect(() => {
    render();
  }, [render]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      onMouseMove={handleMouseMove}
      onClick={handleClick}
      style={{
        width: '100%',
        height: 'auto',
        cursor: 'crosshair'
      }}
    />
  );
};

export default VoltageHeatmap;
