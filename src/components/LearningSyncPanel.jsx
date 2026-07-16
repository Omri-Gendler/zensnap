import React, { useEffect, useState } from 'react';

export default function LearningSyncPanel() {
  const [url, setUrl] = useState('');
  const [savedUrl, setSavedUrl] = useState('');
  const [count, setCount] = useState(0);
  const [syncOk, setSyncOk] = useState(null);
  const [syncAt, setSyncAt] = useState('');
  const [syncError, setSyncError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  function refreshState() {
    chrome.runtime.sendMessage({ type: 'ZSNAP_GET_STATE' }, (state) => {
      if (chrome.runtime.lastError || !state) return;
      const nextUrl = state.learningApiUrl || '';
      setUrl(nextUrl);
      setSavedUrl(nextUrl);
      setCount(state.learnedCount || 0);
      setSyncOk(state.learningSyncOk);
      setSyncAt(state.learningSyncAt || '');
      setSyncError(state.learningSyncError || '');
    });
  }

  useEffect(() => {
    refreshState();
  }, []);

  function saveUrl() {
    setBusy(true);
    setMessage('');
    chrome.runtime.sendMessage(
      { type: 'ZSNAP_SET_LEARNING_URL', url },
      (res) => {
        setBusy(false);
        if (chrome.runtime.lastError || !res?.ok) {
          setMessage(chrome.runtime.lastError?.message || res?.error || 'Save failed');
          return;
        }
        setSavedUrl(res.url || '');
        setMessage(res.url ? 'Server URL saved' : 'Shared learning turned off');
        refreshState();
      }
    );
  }

  function syncNow() {
    setBusy(true);
    setMessage('');
    chrome.runtime.sendMessage({ type: 'ZSNAP_SYNC_LEARNING' }, (res) => {
      setBusy(false);
      if (chrome.runtime.lastError || !res?.ok) {
        setMessage(chrome.runtime.lastError?.message || res?.error || 'Sync failed');
        refreshState();
        return;
      }
      if (!res.enabled) {
        setMessage('Add a server URL first (see server/README)');
        return;
      }
      setCount(res.count || 0);
      setMessage(`Synced · ${res.count}/${res.max} examples`);
      refreshState();
    });
  }

  const statusLabel = !savedUrl
    ? 'OFF'
    : syncOk === false
      ? 'ERROR'
      : syncOk === true
        ? 'SYNCED'
        : 'READY';

  const statusClass =
    statusLabel === 'SYNCED'
      ? 'zs-status zs-status--in'
      : statusLabel === 'ERROR'
        ? 'zs-status zs-status--soon'
        : 'zs-status';

  return (
    <section className="zs-access zs-learning">
      <div className="zs-access__row">
        <div>
          <h2>Shared learning</h2>
          <p>Save Correction / Good / Bad across PCs</p>
        </div>
        <span className={statusClass}>● {statusLabel}</span>
      </div>

      <div className="zs-access__signed-stack">
        <label className="zs-learning__label" htmlFor="zs-learning-url">
          Learning server URL
        </label>
        <input
          id="zs-learning-url"
          className="zs-learning__input"
          type="url"
          placeholder="https://zensnap-learn.onrender.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={busy}
        />
        <div className="zs-learning__actions">
          <button
            type="button"
            className="zs-learning__btn"
            onClick={saveUrl}
            disabled={busy}
          >
            Save URL
          </button>
          <button
            type="button"
            className="zs-learning__btn zs-learning__btn--primary"
            onClick={syncNow}
            disabled={busy}
          >
            Sync now
          </button>
        </div>
        <p className="zs-hint">
          {count} local example{count === 1 ? '' : 's'}
          {syncAt ? ` · last sync ${new Date(syncAt).toLocaleString()}` : ''}
        </p>
        {syncError ? <p className="zs-hint zs-hint--warn">{syncError}</p> : null}
        {message ? <p className="zs-hint">{message}</p> : null}
      </div>
    </section>
  );
}
