import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';

const DISMISSED_KEY = 'lumen-promo-dismissed';

export default function PromoBanner() {
  const { config } = useApp();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(DISMISSED_KEY) === '1') return undefined;
    // Wait for the page to settle before showing the promotion.
    const timer = setTimeout(() => setVisible(true), 600);
    return () => clearTimeout(timer);
  }, []);

  if (!visible || !config?.promo) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, '1');
    setVisible(false);
  };

  return (
    <div className="promo-banner" data-testid="promo-banner" role="region" aria-label="Promotion">
      <div className="container d-flex align-items-center justify-content-center gap-2">
        <i className="fa-solid fa-truck-fast" aria-hidden="true" />
        <span>
          {config.promo.text} <strong>{config.promo.code}</strong>
        </span>
        <button type="button" className="promo-dismiss" aria-label="Dismiss promotion" data-testid="promo-dismiss" onClick={dismiss}>
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
