import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Nav, toast, Toggle } from '../components/ui';
import { aiPrompt } from '../lib/aiPrompt';
import { useExercises } from '../lib/hooks';
import { PackError, readPack } from '../lib/pack';
import { reviewPack } from './ImportPack';
import { cloudEnabled } from '../lib/sync';

const MCP_URL = `${location.origin}/api/mcp`;

/** Links that open a new chat with the prompt filled in (when it's short enough for a URL). */
const CHATS = [
  { name: 'ChatGPT', url: (q: string) => `https://chatgpt.com/?q=${encodeURIComponent(q)}`, home: 'https://chatgpt.com/' },
  { name: 'Claude', url: (q: string) => `https://claude.ai/new?q=${encodeURIComponent(q)}`, home: 'https://claude.ai/new' },
];
const URL_MAX = 6000;

export function AiImport() {
  const nav = useNavigate();
  const exercises = useExercises();
  const [request, setRequest] = useState('');
  const [names, setNames] = useState(true);
  const [answer, setAnswer] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const prompt = useMemo(
    () => aiPrompt({ request, exerciseNames: names ? exercises.map((e) => e.name) : undefined, file: true }),
    [request, names, exercises],
  );

  const copy = async (text: string, msg = 'Prompt copied') => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
      return true;
    } catch {
      toast("Couldn't copy. Select the text and copy it.");
      return false;
    }
  };

  const open = async (c: (typeof CHATS)[number]) => {
    const short = aiPrompt({ request, file: true });
    // The full prompt (with the exercise names) is too long for a link: copy it and open a new chat.
    if (prompt.length <= URL_MAX) window.open(c.url(prompt), '_blank', 'noopener');
    else if (await copy(prompt, `Prompt copied: paste it into ${c.name}`)) window.open(c.home, '_blank', 'noopener');
    else window.open(c.url(short.slice(0, URL_MAX)), '_blank', 'noopener');
  };

  const review = (text: string) => {
    try {
      const { pack, warnings } = readPack(text);
      reviewPack(nav, pack, warnings, { source: { kind: 'file' } });
    } catch (e) {
      toast(e instanceof PackError ? e.message : "Couldn't read that.");
    }
  };

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 2_000_000) return toast('That file is too big for a routine pack.');
    review(await f.text());
  };

  return (
    <div className="page no-tabs">
      <Nav back title="Import from AI" />
      <p className="pad muted" style={{ margin: '10px 0 4px' }}>
        Plan with your own AI (ChatGPT, Claude, Gemini…), then bring the result here. Ironwood doesn't run the AI, so it costs nothing extra.
      </p>

      <div className="group-label">1. What do you want? (optional)</div>
      <div className="pad">
        <textarea
          className="field"
          rows={3}
          placeholder="e.g. A 4-day upper/lower for a home gym, 45 minutes, bad left shoulder"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
        />
      </div>
      <label className="list-row" style={{ borderTop: 0 }}>
        <div className="grow">
          <div className="t">Include Ironwood's exercise names</div>
          <div className="s">A longer prompt, but exercises match exactly.</div>
        </div>
        <Toggle on={names} onChange={setNames} />
      </label>

      <div className="group-label">2. Give your AI the prompt</div>
      <div className="pad" style={{ display: 'grid', gap: 10 }}>
        <button className="btn primary" onClick={() => copy(prompt)}>
          <Icon name="copy" size={20} /> Copy Prompt
        </button>
        <div className="quick-grid" style={{ padding: 0 }}>
          {CHATS.map((c) => (
            <button key={c.name} className="btn secondary" onClick={() => open(c)}>
              <Icon name="link" /> Open {c.name}
            </button>
          ))}
        </div>
        <details className="prompt-peek">
          <summary>See the prompt ({prompt.length.toLocaleString()} characters)</summary>
          <pre>{prompt}</pre>
        </details>
      </div>

      <div className="group-label">3. Bring the plan back</div>
      <div className="pad">
        <textarea className="field mono" rows={5} placeholder="Paste the AI's answer (the whole thing is fine)" value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <div className="quick-grid" style={{ padding: 0, marginTop: 10 }}>
          <button className="btn primary" disabled={!answer.trim()} onClick={() => review(answer)}>
            Review
          </button>
          <button className="btn secondary" onClick={() => file.current?.click()}>
            <Icon name="upload" /> Choose File
          </button>
        </div>
        <input
          ref={file}
          type="file"
          accept=".json,.txt,application/json,text/plain"
          hidden
          onChange={(e) => {
            void pickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <p className="faint" style={{ fontSize: 13, marginTop: 12 }}>
          You'll see every routine before anything is added. Exercises Ironwood doesn't have become custom exercises.
        </p>
      </div>
      {cloudEnabled && (
        <>
          <div className="group-label">Or connect Ironwood to your AI</div>
          <div className="tip" style={{ marginTop: 0 }}>
            Add Ironwood as a connector and your AI can look up your exercises, routines and workouts, and add routines straight to your app. No copying and pasting.
            <ol className="steps" style={{ margin: '8px 0 0', paddingLeft: 20 }}>
              <li>
                <b>Claude:</b> Settings → Connectors → Add custom connector.
              </li>
              <li>
                <b>ChatGPT:</b> Settings → Apps &amp; Connectors → Create (may need developer mode, depending on your plan).
              </li>
              <li>Use this address, then sign in to Ironwood and allow it:</li>
            </ol>
          </div>
          <div className="pad">
            <button className="btn secondary mono-btn" onClick={() => copy(MCP_URL, 'Address copied')}>
              <Icon name="copy" size={18} /> {MCP_URL}
            </button>
          </div>
        </>
      )}
      <div style={{ height: 28 }} />
    </div>
  );
}
