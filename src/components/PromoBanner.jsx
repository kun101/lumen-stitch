import React, { useState } from 'react';
import { useCatalog } from '../context/AppContext.jsx';
import Icon from './Icon.jsx';

const DISMISSED_KEY = 'lumen-promo-dismissed';
const DEFAULT_PROMO = {
  text: 'Free shipping on orders over $100. New customers save 10% with code',
  code: 'LUMEN10',
};

function isPromoVisible() {
  try {
    return localStorage.getItem(DISMISSED_KEY) !== '1';
  } catch {
    return true;
  }
}

export default function PromoBanner() {
  const { config } = useCatalog();
  const [visible, setVisible] = useState(isPromoVisible);
  const promo = config === null ? DEFAULT_PROMO : config.promo;

  if (!visible || !promo) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors so dismissal still works for the current session.
    }
    setVisible(false);
  };

  return (
    <div className="promo-banner" data-testid="promo-banner" role="region" aria-label="Promotion">
      <div className="container d-flex align-items-center justify-content-center gap-2">
        <Icon name="truck-fast" />
        <span>
          {promo.text} <strong>{promo.code}</strong>
        </span>
        <button type="button" className="promo-dismiss" aria-label="Dismiss promotion" data-testid="promo-dismiss" onClick={dismiss}>
          <Icon name="xmark" />
        </button>
      </div>
    </div>
  );
}
