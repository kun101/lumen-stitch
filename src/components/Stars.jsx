import React from 'react';
import Icon from './Icon.jsx';

export default function Stars({ rating, label = true }) {
  const stars = [];
  for (let i = 1; i <= 5; i++) {
    let name = 'star-regular';
    if (rating >= i) name = 'star';
    else if (rating >= i - 0.5) name = 'star-half-stroke';
    stars.push(<Icon key={i} name={name} />);
  }
  return (
    <span className="stars" aria-label={label ? `Rated ${rating.toFixed(1)} out of 5` : undefined} role={label ? 'img' : undefined}>
      {stars}
    </span>
  );
}
