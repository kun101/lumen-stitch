import React, { useEffect, useRef } from 'react';
import {
  CategoryScale,
  Chart,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
} from 'chart.js';
import { shortDate } from '../lib/format.js';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Filler,
);

export default function PriceHistory({ history }) {
  const canvas = useRef(null);
  useEffect(() => {
    const chart = new Chart(canvas.current, {
      type: 'line',
      data: {
        labels: history.map((h) => shortDate(h.date)),
        datasets: [{
          data: history.map((h) => h.price),
          borderColor: '#c2502b',
          backgroundColor: 'rgba(194, 80, 43, 0.08)',
          fill: true,
          tension: 0.3,
          pointRadius: 0,
          borderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 6, color: '#6f6a63' } },
          y: { ticks: { callback: (v) => `$${v}`, color: '#6f6a63' }, grid: { color: '#ece6dc' } },
        },
      },
    });
    return () => chart.destroy();
  }, [history]);
  return (
    <div className="price-chart" data-testid="price-chart">
      <canvas ref={canvas} aria-label="A4 price over the last six months" role="img" />
    </div>
  );
}
