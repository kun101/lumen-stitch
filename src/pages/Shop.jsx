import React, { startTransition, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCatalog } from '../context/AppContext.jsx';
import ProductCard from '../components/ProductCard.jsx';
import Icon from '../components/Icon.jsx';
import { CATEGORY_LABELS, isNewArrival } from '../lib/format.js';
import { PRICE_RANGES, SORT_OPTIONS, matchesQuery, sortProducts, suggestTerm } from '../lib/search.js';
import { useReveal } from '../lib/useReveal.js';

export default function Shop() {
  const { products, productsLoaded } = useCatalog();
  const [params, setParams] = useSearchParams();

  const query = params.get('q') || '';
  const [searchInput, setSearchInput] = useState(query);
  const deferredQuery = useDeferredValue(searchInput);
  const prevUrlQueryRef = useRef(query);
  const pendingQueriesRef = useRef([]);
  const searchInputRef = useRef(searchInput);
  searchInputRef.current = searchInput;

  const catParam = params.get('cat') || '';
  const categories = useMemo(
    () => catParam.split(',').filter((c) => CATEGORY_LABELS[c]),
    [catParam],
  );
  const price = PRICE_RANGES[params.get('price')] ? params.get('price') : 'any';
  const sort = SORT_OPTIONS[params.get('sort')] ? params.get('sort') : 'featured';

  useEffect(() => {
    document.title = 'Shop all prints — Lumen Prints';
  }, []);

  useEffect(() => {
    if (query === prevUrlQueryRef.current) return;
    prevUrlQueryRef.current = query;
    if (query === searchInputRef.current) {
      pendingQueriesRef.current = [];
      return;
    }
    const idx = pendingQueriesRef.current.indexOf(query);
    if (idx !== -1) {
      pendingQueriesRef.current = pendingQueriesRef.current.slice(idx + 1);
      return;
    }
    pendingQueriesRef.current = [];
    setSearchInput(query);
  }, [query]);

  const applyParamsUpdate = (mutate, { deferred = false } = {}) => {
    const commit = () => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(
            typeof window !== 'undefined' ? window.location.search : prev,
          );
          mutate(next);
          return next;
        },
        { replace: true },
      );
    };
    if (deferred) startTransition(commit);
    else commit();
  };

  const update = (changes, options) => {
    applyParamsUpdate((next) => {
      Object.entries(changes).forEach(([key, value]) => {
        if (!value || value === 'any' || value === 'featured') next.delete(key);
        else next.set(key, value);
      });
    }, options);
  };

  const handleSearchChange = (value) => {
    setSearchInput(value);
    pendingQueriesRef.current.push(value);
    update({ q: value }, { deferred: true });
  };

  const toggleCategory = (key) => {
    applyParamsUpdate((next) => {
      const current = (next.get('cat') || '').split(',').filter((c) => CATEGORY_LABELS[c]);
      const updated = current.includes(key) ? current.filter((c) => c !== key) : [...current, key];
      if (!updated.length) next.delete('cat');
      else next.set('cat', updated.join(','));
    });
  };

  const results = useMemo(
    () =>
      sortProducts(
        products.filter(
          (p) =>
            matchesQuery(p, deferredQuery) &&
            (!categories.length || categories.includes(p.category)) &&
            PRICE_RANGES[price].test(p),
        ),
        sort,
      ),
    [products, deferredQuery, categories, price, sort],
  );
  useReveal([results]);
  const suggestion = useMemo(
    () => (results.length === 0 ? suggestTerm(deferredQuery, products) : null),
    [results.length, deferredQuery, products],
  );

  return (
    <div className="container shop">
      <div className="shop-header">
        <h1>Shop all prints</h1>
        <p className="text-muted">Archival giclée prints in A4, A3 and A2.</p>
      </div>
      <div className="row g-5">
        <aside className="col-lg-3">
          <div className="filters">
            <label htmlFor="search" className="filter-heading">Search</label>
            <div className="search-box">
              <Icon name="magnifying-glass" />
              <input
                id="search"
                type="search"
                className="form-control"
                placeholder="Prints, artists, moods…"
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                data-testid="search-input"
              />
            </div>

            <fieldset>
              <legend className="filter-heading">Style</legend>
              {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                <div className="form-check" key={key}>
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id={`cat-${key}`}
                    checked={categories.includes(key)}
                    onChange={() => toggleCategory(key)}
                    data-testid={`category-${key}`}
                  />
                  <label className="form-check-label" htmlFor={`cat-${key}`}>{label}</label>
                </div>
              ))}
            </fieldset>

            <fieldset>
              <legend className="filter-heading">Price (A4)</legend>
              {Object.entries(PRICE_RANGES).map(([key, range]) => (
                <div className="form-check" key={key}>
                  <input
                    className="form-check-input"
                    type="radio"
                    name="price"
                    id={`price-${key}`}
                    checked={price === key}
                    onChange={() => update({ price: key })}
                    data-testid={`price-${key}`}
                  />
                  <label className="form-check-label" htmlFor={`price-${key}`}>{range.label}</label>
                </div>
              ))}
            </fieldset>
          </div>
        </aside>

        <section className="col-lg-9">
          <div className="results-bar">
            <p data-testid="results-count" aria-live="polite">
              {!productsLoaded ? 'Loading prints…' : `${results.length} ${results.length === 1 ? 'print' : 'prints'}`}
            </p>
            <label className="sort-label">
              Sort by
              <select className="form-select" value={sort} onChange={(e) => update({ sort: e.target.value })} data-testid="sort-select">
                {Object.entries(SORT_OPTIONS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
          </div>

          {!productsLoaded ? (
            <div className="page-spinner" role="status">
              <div className="spinner-border" aria-hidden="true" />
              <span className="visually-hidden">Loading prints…</span>
            </div>
          ) : results.length === 0 ? (
            <div className="empty-results" data-testid="no-results">
              <p>No prints match “{deferredQuery}”.</p>
              {suggestion && (
                <p>
                  Did you mean{' '}
                  <button type="button" className="btn btn-link p-0 align-baseline" onClick={() => handleSearchChange(suggestion)} data-testid="search-suggestion">
                    {suggestion}
                  </button>
                  ?
                </p>
              )}
            </div>
          ) : (
            <div className="row g-4" data-testid="product-grid">
              {results.map((p) => (
                <div className="col-6 col-md-4" key={p.id}>
                  <ProductCard product={p} isNew={isNewArrival(p, products)} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
