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

export function useEngine() {
  const wsRef = useRef<WebSocket | null>(null);
  const requestIdRef = useRef(0);
  const queueRef = useRef<AnalysisRequest[]>([]);
  const streamIdRef = useRef(0);
  const [connected, setConnected] = useState(false);
  const [engineName, setEngineName] = useState<string | null>(null);
  const [info, setInfo] = useState<EngineInfo | null>(null);
  const [lines, setLines] = useState<EngineInfo[]>([]);
  const [result, setResult] = useState<EngineResult | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [shallow, setShallow] = useState<ShallowScore | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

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
          const mipv = infoMsg.multipv ?? 1;
          if (infoMsg.depth <= 6 && mipv === 1) {
            setShallow({ cp: infoMsg.score_cp, mate: infoMsg.score_mate, fen: infoMsg.fen });
          }
          if (request.kind !== 'main') return;

          const startsNewStream = streamIdRef.current !== request.id;
          streamIdRef.current = request.id;
          setLines((prev) => {
            const next = startsNewStream ? [] : [...prev];
            next[mipv - 1] = infoMsg;
            return next.slice(0, 3);
          });
          if (mipv === 1) setInfo(infoMsg);
        } else if (data.type === 'bestmove') {
          if (request.kind === 'main') setResult(data as unknown as EngineResult);
          finishRequest();
        } else if (data.type === 'stopped') {
          finishRequest();
        }
      };
      wsRef.current = ws;
    };

    connect();
    return () => {
      disposed = true;
      queueRef.current = [];
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  const send = useCallback((fen: string, depth: number, multipv: number, kind: 'main' | 'shallow') => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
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
