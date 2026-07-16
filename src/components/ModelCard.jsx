import React from 'react';

const MODELS = [
  {
    id: 'groq',
    name: 'Groq',
    description: 'Free cloud llama-3.3-70b-versatile',
    accent: 'teal',
  },
  {
    id: 'haiku',
    name: 'Haiku',
    description: 'Cloud — unused',
    accent: 'muted',
    soon: true,
  },
  {
    id: 'sonnet',
    name: 'Sonnet',
    description: 'Cloud — unused',
    accent: 'muted',
    soon: true,
  },
  {
    id: 'opus',
    name: 'Opus',
    description: 'Cloud — unused',
    accent: 'muted',
    soon: true,
  },
];

export default function ModelCard({ selectedModel, onSelect, disabled = false }) {
  return (
    <div className="zs-models" role="listbox" aria-label="Model selection">
      {MODELS.map((model) => {
        const isActive =
          selectedModel === model.id || (!selectedModel && model.id === 'groq');
        const isDisabled = disabled || model.soon;

        return (
          <button
            key={model.id}
            type="button"
            role="option"
            aria-selected={isActive}
            disabled={isDisabled}
            className={[
              'zs-model',
              `zs-model--${model.accent}`,
              isActive && !model.soon ? 'zs-model--active' : '',
              model.soon ? 'zs-model--soon' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => {
              if (!isDisabled) onSelect(model.id);
            }}
          >
            {model.soon && <span className="zs-model__badge">SOON</span>}
            <span className="zs-model__name">{model.name}</span>
            <span className="zs-model__desc">{model.description}</span>
          </button>
        );
      })}
    </div>
  );
}
