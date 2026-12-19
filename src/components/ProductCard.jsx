import React from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { formatPrice, isNewArrival } from '../lib/format.js';
import Stars from './Stars.jsx';

export default function ProductCard({ product }) {
  const { products } = useApp();
  if (!product) return null;
  const isNew = Array.isArray(products) && products.length > 0 && isNewArrival(product, products);
  return (
    <article className="product-card reveal" data-testid="product-card" data-slug={product.slug}>
      <Link to={`/product/${product.slug}`} className="product-card-link">
        <div className="product-card-media">
          <img src={product.image} alt={product.title} data-testid="product-image" />
          {isNew && <span className="badge-new">New</span>}
        </div>
        <div className="product-card-body">
          <h3 className="product-card-title">{product.title}</h3>
          <p className="product-card-artist">{product.artist}</p>
          <div className="product-card-meta">
            <Stars rating={product.rating} />
            <span className="review-count">({product.reviewCount})</span>
          </div>
          <p className="product-card-price" data-testid="card-price">from {formatPrice(product.prices?.A4 ?? 0)}</p>
        </div>
      </Link>
    </article>
  );
}
