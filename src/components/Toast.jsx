import React from 'react';
import { useToast } from '../context/AppContext.jsx';
import Icon from './Icon.jsx';

export default function Toast() {
  const { toast } = useToast();
  if (!toast) return null;
  return (
    <div className="toast-lp" role="status" data-testid="toast">
      <Icon name="circle-check" /> {toast}
    </div>
  );
}
