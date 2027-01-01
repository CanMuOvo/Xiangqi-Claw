import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import './CoachPanel.css';

export interface CoachMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  sandboxMoves?: string[];
  fen?: string;
}

interface Props {
  fen: string;
  historyCn: string;
  playerAtBottom: 'w' | 'b';
  messages: CoachMessage[];
  setMessages: Dispatch<SetStateAction<CoachMessage[]>>;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  onDemoMoves?: (moves: string[]) => void;
}

const QUICK_QUESTIONS = ['当前谁优势？', '我该怎么走？', '可以绝杀吗？'];

export default function CoachPanel({
  fen,
  historyCn,
  playerAtBottom,
  messages,
  setMessages,
  input,
  setInput,
  onDemoMoves,
}: Props) {
  const [loading, setLoading] = useState(false);
  const fenRef = useRef(fen);
  const latestFenRef = useRef(fen);
  latestFenRef.current = fen;
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const renderMoves = (text: string, keyStart: number): React.ReactNode[] => {
    const out: React.ReactNode[] = [];
    const moveRe = /([車车馬马象相士仕將将帥帅炮砲兵卒])([一二三四五六七八九1-9１-９])([進进退平])([一二三四五六七八九1-9１-９])/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let k = keyStart;
    while ((m = moveRe.exec(text)) !== null) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const isRed = /[一二三四五六七八九]/.test(m[2]);
      out.push(<span key={k++} className={isRed ? 'mv-red' : 'mv-black'}>{m[0]}</span>);
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  };

  const renderContent = (content: string) => {
    const tokens: React.ReactNode[] = [];
    const re = /【([^】]+)】/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let key = 0;
    while ((m = re.exec(content)) !== null) {
      if (m.index > last) tokens.push(...renderMoves(content.slice(last, m.index), key));
      tokens.push(<span key={key++} className="coach-tag">{m[1]}</span>);
      last = m.index + m[0].length;
    }
    if (last < content.length) tokens.push(...renderMoves(content.slice(last), key));
    return tokens;
  };

  useEffect(() => {
    if (fenRef.current === fen) return;
    fenRef.current = fen;
    requestIdRef.current += 1;
    controllerRef.current?.abort();
    setLoading(false);
    setMessages((prev) => {
      const lastDivider = prev.reduce((index, message, i) => message.role === 'system' ? i : index, -1);
      if (!prev.slice(lastDivider + 1).some((message) => message.role !== 'system')) return prev;
      return [...prev, { role: 'system', content: '—— 局面已变化，以下对话基于新局面的分析 ——' }];
    });
  }, [fen, setMessages]);

  useEffect(() => () => {
    requestIdRef.current += 1;
    controllerRef.current?.abort();
  }, []);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  // 取消本次提问：先递增 requestId 使 catch/finally 的请求校验失效，
  // 避免 abort 触发的 catch 再补一条「网络错误」消息
  const cancel = () => {
    requestIdRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    setLoading(false);
    setMessages((prev) => [...prev, { role: 'system', content: '—— 已取消本次提问 ——' }]);
  };

  const send = async (question: string) => {
    const q = question.trim();
    if (!q || loading) return;
    const userMessage: CoachMessage = { role: 'user', content: q };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');

    if (q.includes('对吗')) {
      setMessages((prev) => [...prev, {
        role: 'assistant',
        content: '请在棋盘上走出你想走的一步（引擎分析面板会显示评分变化）；也可以直接告诉我你具体想走哪步（如「走车九进一」），我来分析这步棋和最佳着法的差距。',
      }]);
      return;
    }

    const requestId = ++requestIdRef.current;
    const requestFen = fen;
    const isCurrentRequest = () => requestId === requestIdRef.current && latestFenRef.current === requestFen;
    const lastDivider = messages.reduce((index, message, i) => message.role === 'system' ? i : index, -1);
    const sessionMessages = messages.slice(lastDivider + 1).filter((m) => m.role !== 'system');
    const controller = new AbortController();
    controllerRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 90000);
    setLoading(true);
    try {
      const resp = await fetch('/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fen: requestFen,
          question: q,
          history_cn: historyCn,
          player_at_bottom: playerAtBottom,
          messages: sessionMessages,
        }),
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({}));
      if (!isCurrentRequest()) return;
      const assistant: CoachMessage = resp.ok
        ? {
            role: 'assistant',
            content: data.reply || '请求失败',
            fen: requestFen,
            sandboxMoves: Array.isArray(data.sandbox_moves) && data.sandbox_moves.length > 0
              ? data.sandbox_moves
              : undefined,
          }
        : { role: 'assistant', content: data.detail || '请求失败' };
      setMessages((prev) => [...prev, assistant]);
    } catch {
      if (isCurrentRequest()) {
        setMessages((prev) => [...prev, { role: 'assistant', content: '网络错误或请求超时，请稍后重试' }]);
      }
    } finally {
      window.clearTimeout(timeout);
      if (requestId === requestIdRef.current) {
        controllerRef.current = null;
        setLoading(false);
      }
    }
  };

  return (
    <div className="coach-panel">
      <div className="coach-header">
        <h3>AI 教练</h3>
        <span className="coach-hint">说出你对当前局面的想法</span>
      </div>
      <div className="coach-list" ref={listRef}>
        {messages.length === 0 && (
          <p className="coach-empty">想和教练聊聊当前局面吗？说出你的思路或疑问，例如「我想兑子简化局面」</p>
        )}
        {messages.map((m, i) =>
          m.role === 'system' ? (
            <div key={i} className="coach-divider">{m.content}</div>
          ) : (
            <div key={i} className={`coach-msg ${m.role}`}>
              <span className="coach-msg-label">{m.role === 'user' ? '你' : '教练'}</span>
              <div className="coach-msg-body">
                <div className="coach-msg-content">{renderContent(m.content)}</div>
                {m.role === 'assistant' && m.sandboxMoves && m.sandboxMoves.length > 0 && m.fen === fen && (
                  <button className="coach-demo" onClick={() => onDemoMoves?.(m.sandboxMoves!)}>▶ 沙盘演示推演</button>
                )}
              </div>
            </div>
          ),
        )}
        {loading && (
          <div className="coach-msg assistant">
            <span className="coach-msg-label">教练</span>
            <span className="coach-msg-content coach-typing">正在思考…</span>
          </div>
        )}
      </div>
      <form className="coach-input-row" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <input className="coach-input" value={input} onChange={(e) => setInput(e.target.value)}
          placeholder="输入你对当前局面的想法..." disabled={loading} />
        {loading ? (
          <button type="button" className="coach-send cancel" onClick={cancel}>取消</button>
        ) : (
          <button type="submit" className="coach-send" disabled={!input.trim()}>发送</button>
        )}
      </form>
      <div className="coach-quick">
        {QUICK_QUESTIONS.map((q) => (
          <button key={q} className="coach-quick-btn" onClick={() => void send(q)} disabled={loading}>{q}</button>
        ))}
      </div>
    </div>
  );
}
