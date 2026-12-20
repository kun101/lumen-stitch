import React from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../context/AppContext.jsx';
import { formatPrice, isNewArrival } from '../lib/format.js';
import { PRODUCT_WIDTHS, webpSrcSet } from '../lib/images.js';
import Stars from './Stars.jsx';

const ProductCard = React.memo(function ProductCard({ product }) {
  const { products } = useCatalog();
  if (!product) return null;
  const isNew = Array.isArray(products) && products.length > 0 && isNewArrival(product, products);
  return (
    <article className="product-card reveal" data-testid="product-card" data-slug={product.slug}>
      <Link to={`/product/${product.slug}`} className="product-card-link">
        <div className="product-card-media">
          <img
            src={product.image}
            srcSet={webpSrcSet(product.image, PRODUCT_WIDTHS)}
            sizes="(max-width: 767px) 50vw, (max-width: 991px) 600px, 600px"
            alt={product.title}
            width={product.imageWidth || 1200}
            height={product.imageHeight || 1200}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            data-testid="product-image"
          />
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
});

export default ProductCard;
