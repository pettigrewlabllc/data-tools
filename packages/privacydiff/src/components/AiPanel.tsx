import { DEFAULTS, M, labelOf, noticeRequest, redact, isCategory, type ModelConfig, type Rejection } from '@data-tools/core';
import { C } from '../copy';

export interface AiState extends ModelConfig { enabled: boolean }

/** Local Ollama first, with no model filled in: the person names one they have pulled. */
export const LOCAL_AI: Pick<ModelConfig, 'kind' | 'endpoint' | 'model'> = { kind: 'openai-compatible', endpoint: 'http://127.0.0.1:11434/v1', model: '' };
export const defaultAi: AiState = { enabled: false, ...LOCAL_AI, apiKey: '' };
const presetFor = (kind: AiState['kind']) => (kind === 'anthropic' ? { kind, ...DEFAULTS.anthropic } : LOCAL_AI);

export const rejectionText = (r: Rejection) => M.aiRejected[r.reason](isCategory(r.category) ? labelOf(r.category) : r.category);

export function AiPanel({ ai, setAi, notice, busy, message, rejected, onRun }: {
  ai: AiState; setAi: (a: AiState) => void; notice: string; busy: boolean; message: string; rejected: Rejection[]; onRun: () => void;
}) {
  const set = (p: Partial<AiState>) => setAi({ ...ai, ...p });
  const req = ai.enabled ? noticeRequest(ai, notice) : null;
  const shown = req ? JSON.stringify({ url: req.url, headers: redact(req.headers), body: req.body }, null, 2) : '';
  const ready = ai.enabled && notice.trim() && ai.model.trim() && (ai.kind === 'openai-compatible' || ai.apiKey);
  return (
    <section className="ai" aria-labelledby="ai-h">
      <h3 id="ai-h">{C.aiHeading}</h3>
      <p>{C.aiHelp}</p>
      <label className="check">
        <input type="checkbox" checked={ai.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        {C.aiEnable}
      </label>
      {ai.enabled && (
        <div className="ai-form">
          <label>{C.aiProvider}
            <select value={ai.kind} onChange={(e) => set(presetFor(e.target.value as AiState['kind']))}>
              <option value="openai-compatible">{C.aiLocal}</option>
              <option value="anthropic">{C.aiAnthropic}</option>
            </select>
          </label>
          <label>{C.aiEndpoint}<input value={ai.endpoint} onChange={(e) => set({ endpoint: e.target.value })} spellCheck={false} /></label>
          <label>{C.aiModel}<input value={ai.model} onChange={(e) => set({ model: e.target.value })} spellCheck={false} aria-describedby={ai.kind === 'openai-compatible' ? 'ai-model-hint' : undefined} /></label>
          {ai.kind === 'openai-compatible' && <p id="ai-model-hint" className="muted">{C.aiModelHint}</p>}
          <label>{C.aiKey}<input type="password" value={ai.apiKey} onChange={(e) => set({ apiKey: e.target.value })} autoComplete="off" spellCheck={false} /></label>
          <p className="muted">{C.aiKeyNote}</p>
          <div className="payload">
            <h4>{C.aiPayloadHeading}</h4>
            <p className="muted">{C.aiPayloadHelp}</p>
            <pre tabIndex={0} aria-label={C.aiPayloadHeading} data-testid="ai-notice">{notice || C.aiNoNotice}</pre>
            <details><summary>{C.aiRequestSummary}</summary><pre tabIndex={0}>{shown}</pre></details>
          </div>
          <button className="primary" disabled={!ready || busy} onClick={onRun}>{busy ? C.aiRunning : C.aiRun}</button>
          {message && <p role="status" className="muted">{message}</p>}
          {rejected.length > 0 && (
            <details data-testid="ai-rejected">
              <summary>{C.aiDroppedSummary(rejected.length)}</summary>
              <ul>{rejected.map((r, i) => <li key={i}>{rejectionText(r)}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
