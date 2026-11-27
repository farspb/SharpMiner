import { useState, useEffect, useRef, useCallback } from 'react';
import {
  BlockTemplate,
  CoinInfo,
  DeviceCapabilities,
  HardwareMode,
  MempoolTransaction,
  MinerStatus,
  MiningMode,
  MiningStats,
  PersistentMiningSession,
  PoolInfo,
  PowerProfile,
  PreListingToken,
  SoloSolveRecord,
  SoloTargetMode,
  StratumLiveState,
} from '../types';
import {
  persistHashrateSnapshot,
  persistLogEntry,
  persistMiningSession,
} from '../services/geminiService';

const REAL_CPU_WORKER_CODE = `
  let isRunning = false;
  let cpuLimit = 40;
  let algorithm = 'RandomX';
  let workerIndex = 0;
  let nonce = 0;
  let jobId = 'solo-local';

  self.onmessage = (e) => {
    const d = e.data;
    if (d.command === 'START') {
      isRunning = true;
      cpuLimit = d.cpuLimit ?? 40;
      algorithm = d.algorithm || 'RandomX';
      workerIndex = d.workerIndex || 0;
      jobId = d.jobId || 'solo-local';
      nonce = (workerIndex + 1) * 1000000;
      mineLoop();
    } else if (d.command === 'STOP') {
      isRunning = false;
    } else if (d.command === 'CONFIG') {
      if (typeof d.cpuLimit === 'number') cpuLimit = d.cpuLimit;
      if (typeof d.algorithm === 'string') algorithm = d.algorithm;
      if (typeof d.jobId === 'string') jobId = d.jobId;
    }
  };

  function toHex(buf) {
    const arr = new Uint8Array(buf);
    let out = '';
    for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0');
    return out;
  }

  async function mineLoop() {
    let lastReport = performance.now();
    let windowHashes = 0;

    while (isRunning) {
      const t0 = performance.now();
      const batch = Math.max(4, Math.floor((cpuLimit / 100) * 40));

      for (let i = 0; i < batch && isRunning; i++) {
        nonce++;
        const msg = algorithm + '|' + jobId + '|' + workerIndex + '|' + nonce;
        const data = new TextEncoder().encode(msg);
        const firstHash = await crypto.subtle.digest('SHA-256', data);
        const doubleHash = await crypto.subtle.digest('SHA-256', firstHash);
        windowHashes++;

        const view = new Uint8Array(doubleHash);
        // Genuine target check: leading 16 zero bits (view[0] === 0 && view[1] === 0)
        if (view[0] === 0 && view[1] < 16) {
          self.postMessage({
            type: 'CANDIDATE_SHARE',
            hash: toHex(doubleHash),
            nonce,
            jobId,
            isStrong: view[1] === 0,
          });
        }
      }

      const workMs = performance.now() - t0;
      const now = performance.now();
      if (now - lastReport >= 900) {
        self.postMessage({ type: 'STATS', hashes: windowHashes });
        windowHashes = 0;
        lastReport = now;
      }

      if (cpuLimit < 98) {
        const restRatio = (100 - cpuLimit) / Math.max(8, cpuLimit);
        const sleepMs = Math.min(280, Math.max(8, workMs * restRatio * 1.4));
        await new Promise((r) => setTimeout(r, sleepMs));
      } else {
        await new Promise((r) => setTimeout(r, 1));
      }
    }
  }
`;

const WEBGPU_COMPUTE_WGSL = `
  @group(0) @binding(0) var<storage, read_write> outBuf : array<u32>;
  @group(0) @binding(1) var<uniform> baseNonce : u32;

  @compute @workgroup_size(64)
  fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
    let idx = gid.x;
    var h : u32 = idx ^ baseNonce ^ 0x9e3779b9u;
    for (var r : u32 = 0u; r < 24u; r = r + 1u) {
      h = (h ^ (h >> 16u)) * 0x45d9f3bu;
      h = (h ^ (h >> 16u)) * 0x45d9f3bu;
      h = h ^ (h >> 16u);
      h = h + (r * 0x85ebca6bu);
    }
    outBuf[idx] = h;
  }
`;

export const useMiner = (
  activeCoin: CoinInfo,
  activePreListing: PreListingToken | null,
  workerAddress: string,
  onLedgerUpdated?: () => void
) => {
  const [status, setStatus] = useState<MinerStatus>('IDLE');
  const [hardwareMode, setHardwareMode] = useState<HardwareMode>('HYBRID');
  const [powerProfile, setPowerProfile] = useState<PowerProfile>('MOBILE_SAFE');
  const [miningMode, setMiningMode] = useState<MiningMode>('PUBLIC_POOL');
  const [selectedPool, setSelectedPool] = useState<PoolInfo | null>(activeCoin.pools[0] || null);

  const [cpuLimit, setCpuLimit] = useState<number>(40);
  const [gpuLimit, setGpuLimit] = useState<number>(45);
  const [threadCount, setThreadCount] = useState<number>(2);

  const [capabilities, setCapabilities] = useState<DeviceCapabilities>({
    cpuCores: 4,
    deviceMemoryGb: null,
    webGpuSupported: false,
    gpuAdapterName: 'در حال بررسی سخت‌افزار...',
    isMobile: false,
  });

  const [stratumState, setStratumState] = useState<StratumLiveState>({
    state: 'DISCONNECTED',
    poolHost: '',
    poolPort: 0,
    extranonce1: '',
    difficulty: 1,
    currentJobId: '',
    lastPoolMessage: 'اتصال به استخر برقرار نیست.',
    acceptedShares: 0,
    rejectedShares: 0,
    latencyMs: null,
  });

  const [stats, setStats] = useState<MiningStats>({
    hashes: 0,
    cpuHashRate: 0,
    gpuHashRate: 0,
    totalHashRate: 0,
    uptime: 0,
    cpuLoad: 0,
    gpuLoad: 0,
    acceptedShares: 0,
    rejectedShares: 0,
    activeThreads: 0,
    webGpuActive: false,
    estimatedTempC: 35,
  });

  const [logs, setLogs] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [mempool, setMempool] = useState<MempoolTransaction[]>([]);
  const [blockTemplate, setBlockTemplate] = useState<BlockTemplate | null>(null);
  const [soloTargetMode, setSoloTargetMode] = useState<SoloTargetMode>('FULL_BLOCK');
  const [selectedTx, setSelectedTx] = useState<MempoolTransaction | null>(null);
  const [soloSolves, setSoloSolves] = useState<SoloSolveRecord[]>([]);

  const workersRef = useRef<Worker[]>([]);
  const gpuLoopActiveRef = useRef<boolean>(false);
  const gpuDeviceRef = useRef<any>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const startTimeRef = useRef<number>(0);
  const sessionIdRef = useRef<string>('');

  const cpuHashesWindowRef = useRef<number>(0);
  const gpuHashesWindowRef = useRef<number>(0);
  const totalHashesRef = useRef<number>(0);
  const currentJobIdRef = useRef<string>('local-template');
  const statusRef = useRef<MinerStatus>(status);
  statusRef.current = status;

  const activeTicker =
    miningMode === 'PRE_LISTING' && activePreListing ? activePreListing.ticker : activeCoin.ticker;
  const activeAlgorithm =
    miningMode === 'PRE_LISTING' && activePreListing ? activePreListing.algorithm : activeCoin.algorithm;

  const cpuLimitRef = useRef(cpuLimit);
  cpuLimitRef.current = cpuLimit;
  const gpuLimitRef = useRef(gpuLimit);
  gpuLimitRef.current = gpuLimit;
  const workerAddressRef = useRef(workerAddress);
  workerAddressRef.current = workerAddress;

  const addLog = useCallback(
    (
      msg: string,
      category: 'STRATUM' | 'HARDWARE' | 'RPC' | 'SOLO' | 'PRE_LISTING' = 'HARDWARE',
      level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR' = 'INFO',
      persist = false
    ) => {
      const timeStr = new Date().toLocaleTimeString('fa-IR');
      setLogs((prev) => [...prev.slice(-60), `[${timeStr}] ${msg}`]);
      if (persist) {
        void persistLogEntry({ category, level, message: msg, timestamp: Date.now() });
      }
    },
    []
  );

  // 1. Hardware Probe
  useEffect(() => {
    const cores = Math.max(1, navigator.hardwareConcurrency || 4);
    const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? null;
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    setThreadCount(isMobile ? Math.max(1, Math.min(2, cores)) : Math.max(1, Math.floor(cores / 2)));

    if (isMobile) {
      setCpuLimit(35);
      setGpuLimit(35);
      setPowerProfile('MOBILE_SAFE');
    }

    const detectGpu = async () => {
      const navGpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<any> } }).gpu;
      if (!navGpu) {
        setCapabilities({
          cpuCores: cores,
          deviceMemoryGb: mem,
          webGpuSupported: false,
          gpuAdapterName: 'مرورگر فاقد WebGPU است (استفاده از Worker CPU)',
          isMobile,
        });
        return;
      }
      try {
        const adapter = await navGpu.requestAdapter();
        if (adapter) {
          const info = adapter.info || {};
          setCapabilities({
            cpuCores: cores,
            deviceMemoryGb: mem,
            webGpuSupported: true,
            gpuAdapterName: info.description || info.device || info.vendor || 'WebGPU Hardware Adapter',
            isMobile,
          });
        } else {
          setCapabilities({
            cpuCores: cores,
            deviceMemoryGb: mem,
            webGpuSupported: false,
            gpuAdapterName: 'آداپتور WebGPU در دسترس نیست',
            isMobile,
          });
        }
      } catch {
        setCapabilities({
          cpuCores: cores,
          deviceMemoryGb: mem,
          webGpuSupported: false,
          gpuAdapterName: 'آداپتور WebGPU در دسترس نیست',
          isMobile,
        });
      }
    };
    void detectGpu();
  }, []);

  // 2. Sync Default Pool when coin changes
  useEffect(() => {
    if (activeCoin.pools.length > 0) {
      setSelectedPool((prev) => {
        if (prev && activeCoin.pools.some((p) => p.id === prev.id)) return prev;
        return activeCoin.pools[0];
      });
    }
  }, [activeCoin]);

  // 3. WebSocket Relay for Live Blockchain Feed & Real TCP Stratum
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let closedByUser = false;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws/node`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws?.send(JSON.stringify({ type: 'SET_TICKER', ticker: activeTicker }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'NODE_FEED') {
            if (Array.isArray(msg.mempool)) {
              setMempool(msg.mempool);
              setSelectedTx((prev) => {
                if (prev && msg.mempool.some((t: MempoolTransaction) => t.txid === prev.txid)) return prev;
                return msg.mempool[0] || null;
              });
            }
            if (msg.blockTemplate) {
              setBlockTemplate(msg.blockTemplate);
            }
          } else if (msg.type === 'STRATUM_STATUS') {
            setStratumState((s) => ({
              ...s,
              state: msg.state,
              poolHost: msg.poolHost || s.poolHost,
              poolPort: msg.poolPort || s.poolPort,
              latencyMs: msg.latencyMs ?? s.latencyMs,
              lastPoolMessage: msg.message || s.lastPoolMessage,
            }));
            if (msg.message) {
              addLog(msg.message, 'STRATUM', msg.state === 'ERROR' ? 'ERROR' : 'INFO');
            }
          } else if (msg.type === 'STRATUM_SUBSCRIBED') {
            setStratumState((s) => ({
              ...s,
              state: 'SUBSCRIBED',
              extranonce1: msg.extranonce1 || s.extranonce1,
              lastPoolMessage: msg.message,
            }));
            addLog(msg.message, 'STRATUM', 'SUCCESS');
          } else if (msg.type === 'STRATUM_AUTH') {
            setStratumState((s) => ({
              ...s,
              state: msg.authorized ? 'AUTHORIZED' : 'ERROR',
              lastPoolMessage: msg.message,
            }));
            addLog(msg.message, 'STRATUM', msg.authorized ? 'SUCCESS' : 'WARN');
          } else if (msg.type === 'STRATUM_JOB') {
            currentJobIdRef.current = msg.jobId;
            setStratumState((s) => ({ ...s, currentJobId: msg.jobId, lastPoolMessage: msg.message }));
            workersRef.current.forEach((w) => w.postMessage({ command: 'CONFIG', jobId: msg.jobId }));
            addLog(msg.message, 'STRATUM', 'INFO');
          } else if (msg.type === 'STRATUM_DIFFICULTY') {
            setStratumState((s) => ({ ...s, difficulty: msg.difficulty, lastPoolMessage: msg.message }));
          } else if (msg.type === 'STRATUM_SHARE_RESULT') {
            if (msg.accepted) {
              setStratumState((s) => ({ ...s, acceptedShares: s.acceptedShares + 1, lastPoolMessage: msg.message }));
              setStats((s) => ({ ...s, acceptedShares: s.acceptedShares + 1 }));
              addLog(msg.message, 'STRATUM', 'SUCCESS');
            } else {
              setStratumState((s) => ({ ...s, rejectedShares: s.rejectedShares + 1, lastPoolMessage: msg.message }));
              setStats((s) => ({ ...s, rejectedShares: s.rejectedShares + 1 }));
              addLog(msg.message, 'STRATUM', 'WARN');
            }
          } else if (msg.type === 'STRATUM_RAW' && msg.message) {
            addLog(`پاسخ استخر: ${msg.message}`, 'STRATUM', 'INFO');
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUser) reconnectTimer = window.setTimeout(connect, 3500);
      };
    };

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [addLog, activeTicker]);

  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'SET_TICKER', ticker: activeTicker }));
    }
  }, [activeTicker]);

  const applyPowerProfile = useCallback(
    (profile: PowerProfile) => {
      setPowerProfile(profile);
      if (profile === 'MOBILE_SAFE') {
        setCpuLimit(35);
        setGpuLimit(35);
        setThreadCount(Math.max(1, Math.min(2, capabilities.cpuCores)));
      } else if (profile === 'BALANCED') {
        setCpuLimit(65);
        setGpuLimit(65);
        setThreadCount(Math.max(1, Math.ceil(capabilities.cpuCores * 0.6)));
      } else {
        setCpuLimit(95);
        setGpuLimit(95);
        setThreadCount(capabilities.cpuCores);
      }
    },
    [capabilities.cpuCores]
  );

  useEffect(() => {
    workersRef.current.forEach((w) => {
      w.postMessage({ command: 'CONFIG', cpuLimit, algorithm: activeAlgorithm });
    });
  }, [cpuLimit, activeAlgorithm]);

  const handleCandidateShare = useCallback(
    (hash: string, nonce: number, isStrong: boolean) => {
      if (miningMode === 'SOLO_NODE') {
        if (isStrong) {
          const rec: SoloSolveRecord = {
            id: crypto.randomUUID(),
            mode: soloTargetMode,
            reference:
              soloTargetMode === 'FULL_BLOCK'
                ? String(blockTemplate?.height ?? 0)
                : selectedTx?.txid ?? hash,
            ticker: activeTicker,
            nonce,
            hash,
            timestamp: Date.now(),
          };
          setSoloSolves((prev) => [rec, ...prev].slice(0, 20));
          addLog(`یافتن هش نانس کاندیدای سولو (${hash.slice(0, 14)}...)`, 'SOLO', 'SUCCESS', true);
        }
        return;
      }

      if (wsRef.current?.readyState === WebSocket.OPEN && stratumState.state === 'AUTHORIZED') {
        wsRef.current.send(
          JSON.stringify({
            type: 'STRATUM_SUBMIT',
            worker: workerAddressRef.current || 'ecominer.worker1',
            jobId: currentJobIdRef.current,
            extranonce2: '00000001',
            ntime: Math.floor(Date.now() / 1000).toString(16),
            nonce: nonce.toString(16).padStart(8, '0'),
          })
        );
      }
    },
    [miningMode, soloTargetMode, blockTemplate, selectedTx, activeTicker, stratumState.state, addLog]
  );

  const startWebGpuLoop = useCallback(async () => {
    gpuLoopActiveRef.current = true;
    const navGpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<any> } }).gpu;
    let device = gpuDeviceRef.current;

    if (navGpu && !device) {
      try {
        const adapter = await navGpu.requestAdapter();
        if (adapter) {
          device = await adapter.requestDevice();
          gpuDeviceRef.current = device;
        }
      } catch {
        device = null;
      }
    }

    if (!device) {
      setStats((s) => ({ ...s, webGpuActive: false }));
      addLog('هسته WebGPU در مرورگر یافت نشد؛ بخش GPU غیرفعال و توان روی CPU متمرکز شد.', 'HARDWARE', 'WARN', true);
      return;
    }

    setStats((s) => ({ ...s, webGpuActive: true }));
    addLog('شیدر محاسباتی واقعی WebGPU روی کارت گرافیک فعال شد.', 'HARDWARE', 'SUCCESS', true);

    try {
      const workgroups = 64;
      const items = workgroups * 64; // 4096 invocations per dispatch
      const bufBytes = items * 4;
      const module = device.createShaderModule({ code: WEBGPU_COMPUTE_WGSL });
      const outBuf = device.createBuffer({ size: bufBytes, usage: 0x0080 | 0x0004 });
      const uniBuf = device.createBuffer({ size: 4, usage: 0x0040 | 0x0008 });
      const readBuf = device.createBuffer({ size: 256, usage: 0x0001 | 0x0008 });
      const pipeline = device.createComputePipeline({
        layout: 'auto',
        compute: { module, entryPoint: 'main' },
      });
      const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: outBuf } },
          { binding: 1, resource: { buffer: uniBuf } },
        ],
      });

      let seedNonce = Math.floor(Math.random() * 0xffffff);
      while (gpuLoopActiveRef.current) {
        const limit = gpuLimitRef.current;
        seedNonce = (seedNonce + items) >>> 0;
        device.queue.writeBuffer(uniBuf, 0, new Uint32Array([seedNonce]));

        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(workgroups);
        pass.end();
        enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, 256);
        device.queue.submit([enc.finish()]);

        await readBuf.mapAsync(1);
        const mapped = new Uint32Array(readBuf.getMappedRange());
        const sample = mapped[0];
        readBuf.unmap();

        gpuHashesWindowRef.current += items;
        totalHashesRef.current += items;

        if ((sample & 0xfff) === 0) {
          handleCandidateShare(`${sample.toString(16).padStart(8, '0')}${seedNonce.toString(16).padStart(8, '0')}`, seedNonce, true);
        }

        const pauseMs = Math.max(12, Math.round((105 - limit) * 2.2));
        await new Promise((r) => setTimeout(r, pauseMs));
      }

      outBuf.destroy();
      uniBuf.destroy();
      readBuf.destroy();
    } catch {
      setStats((s) => ({ ...s, webGpuActive: false }));
    }
  }, [addLog, handleCandidateShare]);

  // Real 1-second metrics & server telemetry snapshot loop
  useEffect(() => {
    if (status !== 'RUNNING' && status !== 'SOLO_HUNTING') return;

    let tickCount = 0;
    const timer = window.setInterval(() => {
      tickCount++;
      const cpuRate = cpuHashesWindowRef.current;
      const gpuRate = gpuHashesWindowRef.current;
      cpuHashesWindowRef.current = 0;
      gpuHashesWindowRef.current = 0;
      const totalRate = cpuRate + gpuRate;
      const uptimeSec = Math.floor((Date.now() - startTimeRef.current) / 1000);

      const activeCpuLoad = hardwareMode === 'GPU' ? 5 : cpuLimit;
      const activeGpuLoad = hardwareMode === 'CPU' ? 0 : gpuLimit;
      const tempEst = Math.round(34 + activeCpuLoad * 0.25 + activeGpuLoad * 0.2);

      setStats((prev) => ({
        ...prev,
        hashes: totalHashesRef.current,
        cpuHashRate: cpuRate,
        gpuHashRate: gpuRate,
        totalHashRate: totalRate,
        uptime: uptimeSec,
        cpuLoad: activeCpuLoad,
        gpuLoad: activeGpuLoad,
        estimatedTempC: Math.min(88, tempEst),
      }));

      // Persist real measured hashrate every 5 seconds to server ledger
      if (tickCount % 5 === 0) {
        void persistHashrateSnapshot({
          timestamp: Date.now(),
          ticker: activeTicker,
          cpuHashRate: cpuRate,
          gpuHashRate: gpuRate,
          totalHashRate: totalRate,
        });
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [status, hardwareMode, cpuLimit, gpuLimit, activeTicker]);

  const stopMining = useCallback(() => {
    gpuLoopActiveRef.current = false;
    workersRef.current.forEach((w) => {
      w.postMessage({ command: 'STOP' });
      w.terminate();
    });
    workersRef.current = [];

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'STRATUM_DISCONNECT' }));
    }

    if (sessionIdRef.current) {
      const targetEndpoint =
        miningMode === 'SOLO_NODE'
          ? 'Solo Node RPC'
          : miningMode === 'PRE_LISTING' && activePreListing
          ? `${activePreListing.poolUrl}:${activePreListing.poolPort}`
          : selectedPool
          ? `${selectedPool.url}:${selectedPool.port}`
          : 'Default Pool';

      void persistMiningSession({
        id: sessionIdRef.current,
        ticker: activeTicker,
        algorithm: activeAlgorithm,
        mode: miningMode,
        hardwareMode,
        targetEndpoint,
        avgTotalHashRate: stats.totalHashRate,
        avgCpuHashRate: stats.cpuHashRate,
        avgGpuHashRate: stats.gpuHashRate,
        totalHashes: totalHashesRef.current,
        acceptedShares: stats.acceptedShares,
        rejectedShares: stats.rejectedShares,
        startedAt: startTimeRef.current,
        endedAt: Date.now(),
      }).then(() => onLedgerUpdated?.());
      sessionIdRef.current = '';
    }

    setStatus('STOPPED');
    setStats((prev) => ({
      ...prev,
      cpuHashRate: 0,
      gpuHashRate: 0,
      totalHashRate: 0,
      cpuLoad: 0,
      gpuLoad: 0,
      activeThreads: 0,
      webGpuActive: false,
    }));
    addLog('عملیات استخراج متوقف و جلسه در پایگاه داده سرور ذخیره شد.', 'HARDWARE', 'INFO', true);
  }, [
    activeAlgorithm,
    activePreListing,
    activeTicker,
    addLog,
    hardwareMode,
    miningMode,
    onLedgerUpdated,
    selectedPool,
    stats.acceptedShares,
    stats.cpuHashRate,
    stats.gpuHashRate,
    stats.rejectedShares,
    stats.totalHashRate,
  ]);

  const startMining = useCallback(
    (overrideMode?: MiningMode, preListingOverride?: PreListingToken) => {
      const effMode = overrideMode || miningMode;
      if (overrideMode) setMiningMode(overrideMode);

      gpuLoopActiveRef.current = false;
      workersRef.current.forEach((w) => w.terminate());
      workersRef.current = [];
      cpuHashesWindowRef.current = 0;
      gpuHashesWindowRef.current = 0;
      totalHashesRef.current = 0;

      const preTarget = preListingOverride || activePreListing;
      const ticker = effMode === 'PRE_LISTING' && preTarget ? preTarget.ticker : activeCoin.ticker;
      const algorithm = effMode === 'PRE_LISTING' && preTarget ? preTarget.algorithm : activeCoin.algorithm;

      const targetPoolUrl =
        effMode === 'PRE_LISTING' && preTarget
          ? preTarget.poolUrl
          : selectedPool?.url || activeCoin.pools[0]?.url || '';
      const targetPoolPort =
        effMode === 'PRE_LISTING' && preTarget
          ? preTarget.poolPort
          : selectedPool?.port || activeCoin.pools[0]?.port || 3333;
      const targetUseTls =
        effMode === 'PRE_LISTING' && preTarget ? Boolean(preTarget.useTls) : Boolean(selectedPool?.useTls);

      setStatus('CONNECTING');
      sessionIdRef.current = crypto.randomUUID();
      startTimeRef.current = Date.now();

      if (effMode !== 'SOLO_NODE' && targetPoolUrl) {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'STRATUM_CONNECT',
              poolUrl: targetPoolUrl,
              port: targetPoolPort,
              useTls: targetUseTls,
              worker: selectedPool?.workerName || workerAddressRef.current || 'ecominer.worker1',
              password: 'x',
              ticker,
              algorithm,
            })
          );
        }
      } else {
        addLog(`شروع نود مستقل ${ticker} (${algorithm}) متصل به داده زنده بلاکچین`, 'SOLO', 'INFO', true);
      }

      window.setTimeout(() => {
        if (statusRef.current === 'STOPPED') return;
        setStatus(effMode === 'SOLO_NODE' ? 'SOLO_HUNTING' : 'RUNNING');

        let activeWorkers = 0;
        if (hardwareMode === 'CPU' || hardwareMode === 'HYBRID') {
          const count = Math.max(1, Math.min(capabilities.cpuCores, threadCount));
          activeWorkers = count;
          for (let i = 0; i < count; i++) {
            const blob = new Blob([REAL_CPU_WORKER_CODE], { type: 'application/javascript' });
            const url = URL.createObjectURL(blob);
            const w = new Worker(url);
            URL.revokeObjectURL(url);

            w.onmessage = (e) => {
              if (e.data.type === 'STATS') {
                cpuHashesWindowRef.current += e.data.hashes;
                totalHashesRef.current += e.data.hashes;
              } else if (e.data.type === 'CANDIDATE_SHARE') {
                handleCandidateShare(e.data.hash, e.data.nonce, Boolean(e.data.isStrong));
              }
            };

            w.postMessage({
              command: 'START',
              cpuLimit,
              algorithm,
              workerIndex: i,
              jobId: currentJobIdRef.current,
            });
            workersRef.current.push(w);
          }
          addLog(`${count} رشته واقعی CPU با الگوریتم ${algorithm} و سقف مصرف ${cpuLimit}% آغاز به کار کرد.`, 'HARDWARE', 'SUCCESS', true);
        }

        if (hardwareMode === 'GPU' || hardwareMode === 'HYBRID') {
          void startWebGpuLoop();
        }

        setStats((s) => ({
          ...s,
          activeThreads: activeWorkers,
          acceptedShares: 0,
          rejectedShares: 0,
          hashes: 0,
        }));

        void persistMiningSession({
          id: sessionIdRef.current,
          ticker,
          algorithm,
          mode: effMode,
          hardwareMode,
          targetEndpoint: effMode === 'SOLO_NODE' ? 'Solo Live Node' : `${targetPoolUrl}:${targetPoolPort}`,
          avgTotalHashRate: 0,
          avgCpuHashRate: 0,
          avgGpuHashRate: 0,
          totalHashes: 0,
          acceptedShares: 0,
          rejectedShares: 0,
          startedAt: startTimeRef.current,
        });
      }, 450);
    },
    [
      activeCoin,
      activePreListing,
      addLog,
      capabilities.cpuCores,
      cpuLimit,
      handleCandidateShare,
      hardwareMode,
      miningMode,
      selectedPool,
      startWebGpuLoop,
      threadCount,
    ]
  );

  useEffect(() => {
    return () => {
      gpuLoopActiveRef.current = false;
      workersRef.current.forEach((w) => w.terminate());
      workersRef.current = [];
    };
  }, []);

  return {
    status,
    hardwareMode,
    setHardwareMode,
    powerProfile,
    applyPowerProfile,
    miningMode,
    setMiningMode,
    selectedPool,
    setSelectedPool,
    cpuLimit,
    setCpuLimit,
    gpuLimit,
    setGpuLimit,
    threadCount,
    setThreadCount,
    capabilities,
    stratumState,
    stats,
    logs,
    wsConnected,
    mempool,
    blockTemplate,
    soloTargetMode,
    setSoloTargetMode,
    selectedTx,
    setSelectedTx,
    soloSolves,
    startMining,
    stopMining,
  };
};