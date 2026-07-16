import React, { useEffect, useState } from 'react';

export default function AccessPanel() {
  const [groqKey, setGroqKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function refreshKeyState() {
    chrome.runtime.sendMessage({ type: 'ZSNAP_GET_GROQ_KEY' }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      setHasKey(Boolean(res.hasKey));
      setGroqKey('');
    });
  }

  useEffect(() => {
    refreshKeyState();
  }, []);

  function saveKey() {
    setBusy(true);
    setMessage('');
    chrome.runtime.sendMessage(
      { type: 'ZSNAP_SET_GROQ_KEY', key: groqKey },
      (res) => {
        setBusy(false);
        if (chrome.runtime.lastError || !res?.ok) {
          setMessage(chrome.runtime.lastError?.message || res?.error || 'Save failed');
          return;
        }
        setHasKey(Boolean(res.hasKey));
        setGroqKey('');
        setMessage(res.hasKey ? 'Groq API key saved on this browser' : 'Groq API key cleared');
        refreshKeyState();
      }
    );
  }

  return (
    <section className="zs-access">
      <div className="zs-access__row">
        <div>
          <h2>Groq</h2>
          <p>Free cloud llama3 — no local install</p>
        </div>
        <span className={`zs-status ${hasKey ? 'zs-status--in' : 'zs-status--soon'}`}>
          ● {hasKey ? 'KEY SET' : 'KEY NEEDED'}
        </span>
      </div>
      <div className="zs-access__signed-stack">
        <p className="zs-hint">
          Free cloud llama-3.3-70b via Groq. Click Summary on any ticket — no
          local install needed.
        </p>
        <label className="zs-learning__label" htmlFor="zs-groq-key">
          Groq API key
        </label>
        <input
          id="zs-groq-key"
          className="zs-learning__input"
          type="password"
          placeholder={hasKey ? '•••••••• (saved — paste to replace)' : 'gsk_…'}
          value={groqKey}
          onChange={(e) => setGroqKey(e.target.value)}
          disabled={busy}
          autoComplete="off"
        />
        <div className="zs-learning__actions">
          <button
            type="button"
            className="zs-learning__btn zs-learning__btn--primary"
            onClick={saveKey}
            disabled={busy || !groqKey.trim()}
          >
            Save key
          </button>
        </div>
        {message ? <p className="zs-hint">{message}</p> : null}
      </div>
    </section>
  );
}
