import { useCallback, useEffect, useRef, useState } from 'react';

export interface EngineInfo {
  fen: string;
  depth: number;
  score_cp: number;
  score_mate: number | null;
  wdl: [number, number, number] | null;
  pv: string[];
  pv_cn?: string[];
  nodes: number;
  nps: number;
  multipv?: number;
}

export interface EngineResult {
  fen: string;
  best_move: string;
  best_move_cn?: string;
  ponder: string | null;
  depth: number;
}

export interface ShallowScore {
  cp: number;
  mate: number | null;
  fen: string;
}

interface AnalysisRequest {
  id: number;
  fen: string;
  kind: 'main' | 'shallow';
}

export function useEngine(currentFen?: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const requestIdRef = useRef(0);
  const queueRef = useRef<AnalysisRequest[]>([]);
  const streamIdRef = useRef(0);
  const currentFenRef = useRef<string | null>(null);
  const latestMainFenRef = useRef<string | null>(null);
  const latestShallowFenRef = useRef<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [engineName, setEngineName] = useState<string | null>(null);
  const [info, setInfo] = useState<EngineInfo | null>(null);
  const [lines, setLines] = useState<EngineInfo[]>([]);
  const [result, setResult] = useState<EngineResult | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [shallow, setShallow] = useState<ShallowScore | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    currentFenRef.current = currentFen ?? null;
  }, [currentFen]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;
    let rafId: number | null = null;
    const pending = {
      resetLines: false,
      hasLines: false,
      lines: new Map<number, EngineInfo>(),
      info: null as EngineInfo | null,
      shallow: null as ShallowScore | null,
    };

    const clearPending = () => {
      pending.resetLines = false;
      pending.hasLines = false;
      pending.lines.clear();
      pending.info = null;
      pending.shallow = null;
    };

    // 把同一帧内到达的多条 info 合并成一次 React 更新（引擎流式分析时消息很密集）
    const flushPending = () => {
      rafId = null;
      if (pending.hasLines) {
        const entries = Array.from(pending.lines.entries());
        const reset = pending.resetLines;
        pending.hasLines = false;
        pending.resetLines = false;
        pending.lines.clear();
        setLines((prev) => {
          const next = reset ? [] : [...prev];
          for (const [mipv, msg] of entries) next[mipv - 1] = msg;
          return next.slice(0, 3);
        });
      }
      if (pending.info) {
        const nextInfo = pending.info;
        pending.info = null;
        setInfo(nextInfo);
      }
      if (pending.shallow) {
        const nextShallow = pending.shallow;
        pending.shallow = null;
        setShallow(nextShallow);
      }
    };

    const scheduleFlush = () => {
      if (rafId === null) rafId = window.requestAnimationFrame(flushPending);
    };

    const flushNow = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
        flushPending();
      }
    };

    const isFresh = (request: AnalysisRequest) => {
      if (currentFenRef.current !== null && request.fen !== currentFenRef.current) return false;
      return request.kind === 'main'
        ? latestMainFenRef.current === request.fen
        : latestShallowFenRef.current === request.fen;
    };

    const finishRequest = () => {
      queueRef.current.shift();
      setAnalysing(queueRef.current.some((request) => request.kind === 'main'));
    };

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws/analysis`);

      ws.onopen = () => {
        setConnected(true);
        setError(null);
        fetch('/api/health')
          .then((r) => r.json())
          .then((d) => setEngineName(d.engine ?? null))
          .catch(() => {});
      };
      ws.onclose = () => {
        queueRef.current = [];
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        clearPending();
        setConnected(false);
        setAnalysing(false);
        if (!disposed) reconnectTimer = window.setTimeout(connect, 2000);
      };
      ws.onmessage = (event) => {
        let data: { type?: string; fen?: string } & Record<string, unknown>;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        const request = queueRef.current[0];
        if (data.type === 'error') {
          setError(typeof data.detail === 'string' ? data.detail : '引擎分析失败，请稍后重试');
          if (request) finishRequest();
          return;
        }
        if (!request || data.fen !== request.fen) return;

        if (data.type === 'info') {
          const infoMsg = data as unknown as EngineInfo;
          if (!isFresh(request)) return;
          const mipv = infoMsg.multipv ?? 1;
          if (infoMsg.depth <= 6 && mipv === 1) {
            pending.shallow = { cp: infoMsg.score_cp, mate: infoMsg.score_mate, fen: infoMsg.fen };
            scheduleFlush();
          }
          if (request.kind !== 'main') return;

          const startsNewStream = streamIdRef.current !== request.id;
          streamIdRef.current = request.id;
          if (startsNewStream) {
            pending.resetLines = true;
            pending.lines.clear();
          }
          pending.lines.set(mipv, infoMsg);
          pending.hasLines = true;
          if (mipv === 1) pending.info = infoMsg;
          scheduleFlush();
        } else if (data.type === 'bestmove') {
          const fresh = isFresh(request);
          flushNow();
          if (request.kind === 'main' && fresh) setResult(data as unknown as EngineResult);
          finishRequest();
        } else if (data.type === 'stopped') {
          flushNow();
          finishRequest();
        }
      };
      wsRef.current = ws;
    };

    connect();
    return () => {
      disposed = true;
      queueRef.current = [];
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      clearPending();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  const send = useCallback((fen: string, depth: number, multipv: number, kind: 'main' | 'shallow') => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    if (kind === 'main') latestMainFenRef.current = fen;
    else latestShallowFenRef.current = fen;
    queueRef.current.push({ id: ++requestIdRef.current, fen, kind });
    setError(null);
    if (kind === 'main') setAnalysing(true);
    wsRef.current.send(JSON.stringify({ fen, depth, multipv }));
  }, []);

  const analyse = useCallback((fen: string, depth = 16) => {
    send(fen, depth, 3, 'main');
  }, [send]);

  const analyseShallow = useCallback((fen: string) => {
    send(fen, 6, 1, 'shallow');
  }, [send]);

  return { connected, engineName, info, lines, result, analysing, shallow, error, analyse, analyseShallow };
}
