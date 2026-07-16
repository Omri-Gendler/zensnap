import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ModelCard from './components/ModelCard.jsx';
import AccessPanel from './components/AccessPanel.jsx';
import LearningSyncPanel from './components/LearningSyncPanel.jsx';
import './styles/popup.css';

const STORAGE_KEYS = {
  model: 'zensnap_model',
};

function Popup() {
  const [selectedModel, setSelectedModel] = useState('groq');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    chrome.storage.local.get([STORAGE_KEYS.model], (result) => {
      if (result[STORAGE_KEYS.model]) {
        setSelectedModel(result[STORAGE_KEYS.model]);
      }
      chrome.storage.local.set({ zensnap_signed_in: true, zensnap_model: 'groq' });
      setReady(true);
    });
  }, []);

  const handleSelectModel = (modelId) => {
    setSelectedModel(modelId);
    chrome.storage.local.set({ [STORAGE_KEYS.model]: modelId });
  };

  if (!ready) {
    return (
      <div className="zs-popup zs-popup--loading">
        <div className="zs-spinner" />
      </div>
    );
  }

  return (
    <div className="zs-popup">
      <header className="zs-header">
        <div className="zs-brand">
          <span className="zs-brand__mark">V</span>
          <div className="zs-brand__text">
            <h1>Zensnap</h1>
            <p>Zendesk writing copilot</p>
          </div>
        </div>
        <span className="zs-pill zs-pill--ok">● Active</span>
      </header>

      <AccessPanel />
      <LearningSyncPanel />

      <section className="zs-section">
        <div className="zs-section__head">
          <h2>Model</h2>
          <p>Groq cloud (llama3)</p>
        </div>
        <ModelCard selectedModel={selectedModel} onSelect={handleSelectModel} />
      </section>

      <footer className="zs-footer">
        <span>Hebrew notes · Undo on ticket</span>
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Popup />
  </React.StrictMode>
);
