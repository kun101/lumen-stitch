import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../context/AppContext.jsx';
import ProductCard from '../components/ProductCard.jsx';
import Icon from '../components/Icon.jsx';
import { CATEGORY_LABELS, formatPrice, isNewArrival } from '../lib/format.js';
import { AVATAR_WIDTHS, HERO_WIDTHS, PRODUCT_WIDTHS, webpSrcSet } from '../lib/images.js';
import { sortProducts } from '../lib/search.js';
import { useReveal } from '../lib/useReveal.js';

function Hero({ hero }) {
  const heroImage = hero?.image || '/images/hero.png';
  return (
    <section className="hero" data-testid="hero">
      <img
        src={heroImage}
        srcSet={webpSrcSet(heroImage, HERO_WIDTHS)}
        sizes="100vw"
        alt=""
        width={2400}
        height={1300}
        fetchPriority="high"
        decoding="sync"
        className="hero-bg"
      />
      <div className="container">
        {hero && (
          <div className="hero-copy">
            <h1>{hero.title}</h1>
            <p className="lead">{hero.subtitle}</p>
            <Link to="/shop" className="btn btn-dark btn-lg">
              {hero.cta} <Icon name="arrow-right" />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}

function FeaturedCarousel({ products }) {
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    if (!products.length) return undefined;
    const id = setInterval(() => setSlide((s) => s + 1), 5000);
    return () => clearInterval(id);
  }, [products.length]);

  if (!products.length) {
    return <div className="featured-carousel" data-testid="featured-carousel" style={{ minHeight: '420px' }} />;
  }
  const index = ((slide % products.length) + products.length) % products.length;
  return (
    <div className="featured-carousel" data-testid="featured-carousel">
      {products.map((p, i) => (
        <div key={p.id} className={`carousel-slide ${i === index ? 'active' : ''}`} aria-hidden={i !== index} data-testid="carousel-slide">
          <div className="row align-items-center g-5">
            <div className="col-md-6">
              {i === index && (
                <img
                  src={p.image}
                  srcSet={webpSrcSet(p.image, PRODUCT_WIDTHS)}
                  sizes="(max-width: 767px) calc(100vw - 24px), 1200px"
                  alt={p.title}
                  width={p.imageWidth || 1200}
                  height={p.imageHeight || 1200}
                  loading="lazy"
                  decoding="async"
                  fetchPriority="low"
                  className="carousel-image"
                />
              )}
            </div>
            <div className="col-md-6">
              <p className="carousel-category">{CATEGORY_LABELS[p.category]}</p>
              <h3 className="carousel-title">{p.title}</h3>
              <p className="carousel-artist">by {p.artist}</p>
              <p className="carousel-description">{p.description.split('\n\n')[0]}</p>
              <p className="carousel-price">from {formatPrice(p.prices.A4)}</p>
              <Link to={`/product/${p.slug}`} className="btn btn-outline-dark" tabIndex={i === index ? 0 : -1}>View print</Link>
            </div>
          </div>
        </div>
      ))}
      <div className="carousel-controls">
        <button type="button" className="carousel-btn" aria-label="Previous slide" data-testid="carousel-prev" onClick={() => setSlide((s) => s - 1)}>
          <Icon name="chevron-left" />
        </button>
        <div className="carousel-dots">
          {products.map((p, i) => (
            <button key={p.id} type="button" aria-label={`Show ${p.title}`} className={i === index ? 'active' : ''} onClick={() => setSlide(i)} />
          ))}
        </div>
        <button type="button" className="carousel-btn" aria-label="Next slide" data-testid="carousel-next" onClick={() => setSlide((s) => s + 1)}>
          <Icon name="chevron-right" />
        </button>
      </div>
    </div>
  );
}

export default function Home() {
  const { config, products, testimonials, loadTestimonials } = useCatalog();
  useReveal([products.length, testimonials.length]);

  useEffect(() => {
    document.title = 'Lumen Prints — Generative art prints';
  }, []);

  useEffect(() => {
    loadTestimonials();
  }, [loadTestimonials]);

  const featured = useMemo(() => products.filter((p) => p.featured), [products]);
  const newest = useMemo(() => sortProducts(products, 'newest').slice(0, 8), [products]);
  const categories = useMemo(
    () =>
      Object.keys(CATEGORY_LABELS).map((key) => ({
        key,
        label: CATEGORY_LABELS[key],
        cover: products.find((p) => p.category === key),
        count: products.filter((p) => p.category === key).length,
      })),
    [products],
  );

  return (
    <>
      <Hero hero={config?.hero} />

      <section className="section">
        <div className="container">
          <div className="section-heading reveal">
            <h2>Featured prints</h2>
            <p>Chosen by our curators this month.</p>
          </div>
          <FeaturedCarousel products={featured} />
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <div className="section-heading reveal">
            <h2>Browse by style</h2>
          </div>
          <div className="row g-4">
            {categories.map((c) => (
              <div className="col-md-4" key={c.key}>
                <Link to={`/shop?cat=${c.key}`} className="category-tile reveal" data-testid={`category-tile-${c.key}`}>
                  {c.cover ? (
                    <img
                      src={c.cover.image}
                      srcSet={webpSrcSet(c.cover.image, PRODUCT_WIDTHS)}
                      sizes="(max-width: 767px) calc(100vw - 24px), 800px"
                      alt=""
                      width={c.cover.imageWidth || 1200}
                      height={c.cover.imageHeight || 1200}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                    />
                  ) : (
                    <div style={{ width: '100%', aspectRatio: '4 / 3', background: 'var(--paper)' }} aria-hidden="true" />
                  )}
                  <span className="category-label">
                    {c.label} <small>{c.count} prints</small>
                  </span>
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-heading reveal d-flex justify-content-between align-items-end">
            <div>
              <h2>New arrivals</h2>
              <p>Fresh from the studio.</p>
            </div>
            <Link to="/shop?sort=newest" className="link-arrow">
              See all <Icon name="arrow-right" />
            </Link>
          </div>
          <div className="row g-4" data-testid="new-arrivals">
            {newest.map((p) => (
              <div className="col-6 col-lg-3" key={p.id}>
                <ProductCard product={p} isNew={isNewArrival(p, products)} />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section promises">
        <div className="container">
          <div className="row g-4 text-center">
            <div className="col-md-4 reveal">
              <Icon name="feather-pointed" />
              <h3>Archival quality</h3>
              <p>310gsm cotton rag paper and pigment inks rated for 100+ years.</p>
            </div>
            <div className="col-md-4 reveal">
              <Icon name="truck-fast" />
              <h3>Free shipping over $100</h3>
              <p>Shipped flat in rigid, plastic-free packaging.</p>
            </div>
            <div className="col-md-4 reveal">
              <Icon name="rotate-left" />
              <h3>30-day returns</h3>
              <p>Not right for your wall? Send it back, no questions asked.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <div className="section-heading reveal">
            <h2>Loved on walls everywhere</h2>
          </div>
          <div className="row g-4" data-testid="testimonials">
            {testimonials.map((t) => (
              <div className="col-md-6 col-lg-4" key={t.id}>
                <figure className="testimonial reveal">
                  <blockquote>“{t.quote}”</blockquote>
                  <figcaption>
                    <img
                      src={t.avatar}
                      srcSet={webpSrcSet(t.avatar, AVATAR_WIDTHS)}
                      sizes="56px"
                      alt=""
                      width={56}
                      height={56}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      className="testimonial-avatar"
                    />
                    <span>
                      <strong>{t.name}</strong>
                      <small>{t.location}</small>
                    </span>
                  </figcaption>
                </figure>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
