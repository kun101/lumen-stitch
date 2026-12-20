import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CategoryScale,
  Chart,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
} from 'chart.js';
import { useApp } from '../context/AppContext.jsx';
import ProductCard from '../components/ProductCard.jsx';
import Stars from '../components/Stars.jsx';
import Icon from '../components/Icon.jsx';
import NotFound from './NotFound.jsx';
import { CATEGORY_LABELS, SIZE_LABELS, formatPrice, longDate, shortDate, timeAgo } from '../lib/format.js';
import { PRODUCT_WIDTHS, ROOM_WIDTHS, webpSrcSet, webpVariant } from '../lib/images.js';
import { useReveal } from '../lib/useReveal.js';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Filler,
);

function PriceHistory({ history }) {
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

function ReviewItem({ review }) {
  return (
    <li className="review reveal" data-testid="review-item">
      <div className="review-head">
        <Stars rating={review.rating} />
        <strong className="review-title">{review.title}</strong>
      </div>
      <p className="review-body">{review.body}</p>
      <p className="review-meta">
        {review.author}
        {review.verified && <span className="verified"><Icon name="circle-check" /> Verified buyer</span>}
        <span>Size {review.size}</span>
        <time dateTime={review.createdAt} title={longDate(review.createdAt)}>{timeAgo(review.createdAt)}</time>
        <span className="helpful"><Icon name="thumbs-up" /> {review.helpful}</span>
      </p>
    </li>
  );
}

export default function Product() {
  const { slug } = useParams();
  const { addToCart } = useApp();
  const [product, setProduct] = useState(undefined);
  const [size, setSize] = useState('A4');
  const [quantity, setQuantity] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [roomPreviewReady, setRoomPreviewReady] = useState(false);
  const mainImgRef = useRef(null);
  useReveal();

  useEffect(() => {
    setProduct(undefined);
    setSize('A4');
    setQuantity(1);
    setShowAll(false);
    setRoomPreviewReady(false);
    fetch(`/api/products/${slug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setProduct);
  }, [slug]);

  useEffect(() => {
    if (product) document.title = `${product.title} by ${product.artist} — Lumen Prints`;
  }, [product]);

  useEffect(() => {
    const img = mainImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setRoomPreviewReady(true);
    }
  }, [product]);

  if (product === undefined) {
    return (
      <div className="container page-spinner" role="status">
        <div className="spinner-border" aria-hidden="true" />
        <span className="visually-hidden">Loading print…</span>
      </div>
    );
  }
  if (product === null) return <NotFound />;

  const histogram = product.reviews.reduce((acc, review) => {
    (acc[review.rating] ??= []).push(review);
    return acc;
  }, {});
  const reviews = showAll ? product.reviews : product.reviews.slice(0, 5);
  const soldPct = Math.round((product.edition.sold / product.edition.size) * 100);

  return (
    <div className="container product-page">
      <nav aria-label="Breadcrumb" className="crumbs">
        <Link to="/shop">Shop</Link> <span aria-hidden="true">/</span>{' '}
        <Link to={`/shop?cat=${product.category}`}>{CATEGORY_LABELS[product.category]}</Link> <span aria-hidden="true">/</span>{' '}
        <span>{product.title}</span>
      </nav>

      <div className="row g-5">
        <div className="col-lg-7">
          <div className="product-media">
            <img
              ref={mainImgRef}
              src={product.image}
              srcSet={webpSrcSet(product.image, PRODUCT_WIDTHS)}
              sizes="(max-width: 991px) calc(100vw - 104px), 1200px"
              alt={product.title}
              width={product.imageWidth || 1200}
              height={product.imageHeight || 1200}
              fetchPriority="high"
              decoding="sync"
              onLoad={() => setRoomPreviewReady(true)}
              className="product-main-image"
              data-testid="product-image"
            />
          </div>
        </div>
        <div className="col-lg-5">
          <div className="product-info">
            <h1 data-testid="product-title">{product.title}</h1>
            <p className="product-artist">by {product.artist}</p>
            <a href="#reviews" className="product-rating">
              <Stars rating={product.rating} /> <span>{product.rating.toFixed(1)} · {product.reviewCount} reviews</span>
            </a>
            <p className="product-price" data-testid="product-price">{formatPrice(product.prices[size])}</p>

            <div className="size-options" role="group" aria-label="Size">
              {product.sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`size-option ${size === s ? 'selected' : ''}`}
                  aria-pressed={size === s}
                  onClick={() => setSize(s)}
                  data-testid={`size-${s}`}
                >
                  <strong>{s}</strong>
                  <small>{SIZE_LABELS[s]}</small>
                </button>
              ))}
            </div>

            <div className="buy-row">
              <label className="visually-hidden" htmlFor="quantity">Quantity</label>
              <input
                id="quantity"
                type="number"
                min="1"
                max="10"
                className="form-control quantity-input"
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                data-testid="quantity-input"
              />
              <button type="button" className="btn btn-dark btn-lg flex-grow-1" onClick={() => addToCart(product, size, quantity)} data-testid="add-to-cart">
                <Icon name="bag-shopping" /> Add to cart
              </button>
            </div>

            <div className="edition">
              <div className="d-flex justify-content-between">
                <span>Limited edition of {product.edition.size}</span>
                <span data-testid="edition-sold">{product.edition.sold} sold</span>
              </div>
              <div className="progress" role="progressbar" aria-valuenow={soldPct} aria-valuemin="0" aria-valuemax="100" aria-label="Edition sold">
                <div className="progress-bar" style={{ width: `${soldPct}%` }} />
              </div>
            </div>

            <ul className="product-perks">
              <li><Icon name="feather-pointed" /> 310gsm cotton rag, pigment inks</li>
              <li><Icon name="truck-fast" /> Ships in 3–5 days · free over $100</li>
              <li><Icon name="rotate-left" /> 30-day returns</li>
            </ul>
          </div>
        </div>
      </div>

      <section className="product-section row g-5">
        <div className="col-lg-7">
          <h2>About this print</h2>
          {product.description.split('\n\n').map((para) => (
            <p key={para}>{para}</p>
          ))}
        </div>
        <div className="col-lg-5">
          <h2>Price history</h2>
          <PriceHistory history={product.priceHistory} />
        </div>
      </section>

      <section className="product-section">
        <h2>See it on a wall</h2>
        <div className={`room-preview${roomPreviewReady ? ' room-preview-ready' : ''}`} data-testid="room-preview">
          <img
            src="/images/room.png"
            srcSet={webpSrcSet('/images/room.png', ROOM_WIDTHS)}
            sizes="(max-width: 767px) 100vw, 1140px"
            alt=""
            width={2000}
            height={1300}
            loading="lazy"
            decoding="async"
            className="room-bg"
          />
          <div
            className="room-frame"
            style={
              roomPreviewReady
                ? {
                    '--room-art-image': `image-set(url("${webpVariant(product.image, 400)}") 1x, url("${webpVariant(product.image, 640)}") 2x)`,
                  }
                : undefined
            }
          >
            <img
              src={product.image}
              srcSet={webpSrcSet(product.image, PRODUCT_WIDTHS)}
              sizes="(max-width: 767px) 22vw, 400px"
              alt={`${product.title} framed on a living room wall`}
              width={product.imageWidth || 1200}
              height={product.imageHeight || 1200}
              loading="lazy"
              decoding="async"
            />
          </div>
        </div>
      </section>

      <section className="product-section" id="reviews">
        <h2>Reviews</h2>
        <div className="row g-5">
          <div className="col-lg-4">
            <div className="review-summary">
              <p className="review-average" data-testid="rating-average">{product.rating.toFixed(1)}</p>
              <Stars rating={product.rating} />
              <p className="text-muted">{product.reviewCount} reviews</p>
              {[5, 4, 3, 2, 1].map((star) => {
                const count = (histogram[star] || []).length;
                return (
                  <div className="histogram-row" key={star}>
                    <span>{star}★</span>
                    <div className="progress"><div className="progress-bar" style={{ width: `${(count / product.reviewCount) * 100}%` }} /></div>
                    <span>{count}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="col-lg-8">
            <ul className="review-list" data-testid="review-list">
              {reviews.map((r) => (
                <ReviewItem key={r.id} review={r} />
              ))}
            </ul>
            {!showAll && product.reviews.length > 5 && (
              <button type="button" className="btn btn-outline-dark" onClick={() => setShowAll(true)} data-testid="show-all-reviews">
                Show all {product.reviewCount} reviews
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="product-section">
        <h2>You may also like</h2>
        <div className="row g-4" data-testid="related-products">
          {product.related.map((p) => (
            <div className="col-6 col-lg-3" key={p.id}>
              <ProductCard product={p} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
