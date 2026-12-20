import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useCartActions, useCatalog } from '../context/AppContext.jsx';
import ProductCard from '../components/ProductCard.jsx';
import Stars from '../components/Stars.jsx';
import Icon from '../components/Icon.jsx';
import NotFound from './NotFound.jsx';
import { consumeBootstrappedProduct } from '../lib/bootstrap.js';
import { CATEGORY_LABELS, SIZE_LABELS, formatPrice, isNewArrival, longDate, shortDate, timeAgo } from '../lib/format.js';
import { PRODUCT_WIDTHS, ROOM_WIDTHS, webpSrcSet, webpVariant } from '../lib/images.js';
import { useReveal } from '../lib/useReveal.js';

function niceStep(range, targetIntervals = 8) {
  const rough = range / Math.max(1, targetIntervals);
  const pow = 10 ** Math.floor(Math.log10(rough));
  const frac = rough / pow;
  let nice;
  if (frac <= 1) nice = 1;
  else if (frac <= 2) nice = 2;
  else if (frac <= 5) nice = 5;
  else nice = 10;
  return nice * pow;
}

function drawPriceChart(canvas, history) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rect = canvas.getBoundingClientRect();
  const cssWidth = rect.width || canvas.parentElement?.clientWidth || 300;
  const cssHeight = rect.height || canvas.parentElement?.clientHeight || 228;
  if (cssWidth <= 0 || cssHeight <= 0) return;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(cssWidth * dpr);
  canvas.height = Math.round(cssHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  if (!Array.isArray(history) || history.length === 0) return;

  const prices = history.map((h) => h.price);
  let minPrice = Math.min(...prices);
  let maxPrice = Math.max(...prices);
  if (minPrice === maxPrice) {
    const pad = Math.max(2, Math.abs(minPrice) * 0.1);
    minPrice = Math.max(0, minPrice - pad);
    maxPrice += pad;
  }

  const step = niceStep(maxPrice - minPrice, 8);
  const yMin = Math.floor(minPrice / step) * step;
  let yMax = Math.ceil(maxPrice / step) * step;
  if (yMax <= yMin) yMax = yMin + step;

  const yTicks = [];
  for (let v = yMin; v <= yMax + step * 1e-6; v += step) {
    yTicks.push(Math.round(v * 1e6) / 1e6);
  }

  const font = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.font = font;

  let maxTickWidth = 0;
  for (const v of yTicks) {
    maxTickWidth = Math.max(maxTickWidth, ctx.measureText(`$${v}`).width);
  }

  const padTop = 10;
  const padRight = 22;
  const padBottom = 26;
  const padLeft = Math.ceil(maxTickWidth) + 14;
  const plotW = Math.max(1, cssWidth - padLeft - padRight);
  const plotH = Math.max(1, cssHeight - padTop - padBottom);
  const ySpan = yMax - yMin;

  const xFor = (i) => (history.length === 1 ? padLeft + plotW / 2 : padLeft + (i / (history.length - 1)) * plotW);
  const yFor = (price) => padTop + plotH - ((price - yMin) / ySpan) * plotH;

  // Horizontal gridlines and y-axis labels
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#ece6dc';
  ctx.fillStyle = '#6f6a63';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (const v of yTicks) {
    const y = yFor(v);
    const crispY = Math.round(y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft - 6, crispY);
    ctx.lineTo(padLeft + plotW, crispY);
    ctx.stroke();
    ctx.fillText(`$${v}`, padLeft - 10, y);
  }

  // Vertical y-axis line
  const crispLeft = Math.round(padLeft) + 0.5;
  ctx.beginPath();
  ctx.moveTo(crispLeft, padTop);
  ctx.lineTo(crispLeft, padTop + plotH);
  ctx.stroke();

  // X-axis labels (up to 6 evenly spaced shortDate labels)
  ctx.fillStyle = '#6f6a63';
  ctx.textBaseline = 'top';
  const labelY = padTop + plotH + 10;
  if (history.length === 1) {
    ctx.textAlign = 'center';
    ctx.fillText(shortDate(history[0].date), xFor(0), labelY);
  } else {
    const labelStep = Math.max(1, Math.ceil((history.length - 1) / 5));
    for (let i = 0; i < history.length; i += labelStep) {
      const x = xFor(i);
      const label = shortDate(history[i].date);
      const halfW = ctx.measureText(label).width / 2;
      if (x - halfW < 2) {
        ctx.textAlign = 'left';
        ctx.fillText(label, 2, labelY);
      } else if (x + halfW > cssWidth - 2) {
        ctx.textAlign = 'right';
        ctx.fillText(label, cssWidth - 2, labelY);
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(label, x, labelY);
      }
    }
  }

  // Data points
  const points = history.map((h, i) => ({ x: xFor(i), y: yFor(h.price) }));

  if (points.length === 1) {
    ctx.fillStyle = '#c2502b';
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, 3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const tension = 0.3;
  const clampY = (y) => Math.max(padTop, Math.min(padTop + plotH, y));
  const traceCurve = () => {
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const cp1x = p1.x + ((p2.x - p0.x) * tension) / 3;
      const cp1y = clampY(p1.y + ((p2.y - p0.y) * tension) / 3);
      const cp2x = p2.x - ((p3.x - p1.x) * tension) / 3;
      const cp2y = clampY(p2.y - ((p3.y - p1.y) * tension) / 3);
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
    }
  };

  // Area fill
  ctx.beginPath();
  traceCurve();
  ctx.lineTo(points[points.length - 1].x, padTop + plotH);
  ctx.lineTo(points[0].x, padTop + plotH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(194, 80, 43, 0.08)';
  ctx.fill();

  // Line stroke
  ctx.beginPath();
  traceCurve();
  ctx.strokeStyle = '#c2502b';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

const PriceHistory = memo(function PriceHistory({ history }) {
  const container = useRef(null);
  const canvas = useRef(null);

  useEffect(() => {
    const draw = () => drawPriceChart(canvas.current, history);
    draw();

    if (typeof ResizeObserver === 'undefined' || !container.current) return undefined;
    const observer = new ResizeObserver(draw);
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [history]);

  return (
    <div className="price-chart" data-testid="price-chart" ref={container}>
      <canvas
        ref={canvas}
        aria-label="A4 price over the last six months"
        role="img"
        style={{ width: '100%', height: '100%', display: 'block' }}
      />
    </div>
  );
});

const ReviewItem = memo(function ReviewItem({ review, getFormattedDate }) {
  const { long, ago } = getFormattedDate(review.createdAt);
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
        <time dateTime={review.createdAt} title={long}>{ago}</time>
        <span className="helpful"><Icon name="thumbs-up" /> {review.helpful}</span>
      </p>
    </li>
  );
});

export default function Product() {
  const { slug } = useParams();
  const { addToCart } = useCartActions();
  const { products } = useCatalog();
  const [product, setProduct] = useState(() => consumeBootstrappedProduct(slug));
  const [size, setSize] = useState('A4');
  const [quantity, setQuantity] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [roomPreviewReady, setRoomPreviewReady] = useState(false);
  const mainImgRef = useRef(null);
  const prevSlugRef = useRef(slug);
  useReveal([product?.id, showAll]);

  useEffect(() => {
    let cancelled = false;
    if (prevSlugRef.current !== slug) {
      prevSlugRef.current = slug;
      setProduct(undefined);
      setSize('A4');
      setQuantity(1);
      setShowAll(false);
      setRoomPreviewReady(false);
    }
    fetch(`/api/products/${slug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setProduct(data);
      });
    return () => {
      cancelled = true;
    };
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

  const histogram = useMemo(() => {
    if (!product?.reviews) return {};
    return product.reviews.reduce((acc, review) => {
      (acc[review.rating] ??= []).push(review);
      return acc;
    }, {});
  }, [product?.reviews]);

  const formatReviewDate = useMemo(() => {
    const now = Date.now();
    const cache = new Map();
    return (createdAt) => {
      let entry = cache.get(createdAt);
      if (!entry) {
        entry = { long: longDate(createdAt), ago: timeAgo(createdAt, now) };
        cache.set(createdAt, entry);
      }
      return entry;
    };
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
            fetchPriority="low"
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
              fetchPriority="low"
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
                <ReviewItem key={r.id} review={r} getFormattedDate={formatReviewDate} />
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
              <ProductCard product={p} isNew={isNewArrival(p, products)} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
