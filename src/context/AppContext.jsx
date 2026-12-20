import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { trackEvent } from '../lib/analytics.js';
import { getBootstrappedConfig } from '../lib/bootstrap.js';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const CART_KEY = 'lumen-cart';

function readCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY) || '[]');
  } catch {
    return [];
  }
}

export function AppProvider({ children }) {
  const [config, setConfig] = useState(getBootstrappedConfig);
  const [products, setProducts] = useState([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [testimonials, setTestimonials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState(readCart);
  const [scrollY, setScrollY] = useState(0);
  const [slide, setSlide] = useState(0);
  const [toast, setToast] = useState(null);
  const testimonialsRequestedRef = useRef(false);

  // Fetch global store config and catalogue in parallel without blocking route mounting.
  useEffect(() => {
    let cancelled = false;
    const configPromise = fetch('/api/config')
      .then((r) => r.json())
      .then((cfg) => {
        if (!cancelled) setConfig(cfg);
      });
    const productsPromise = fetch('/api/products', { headers: { 'X-Fields': 'summary' } })
      .then((r) => r.json())
      .then((catalogue) => {
        if (!cancelled) {
          setProducts(catalogue.products || []);
          setProductsLoaded(true);
        }
      });
    Promise.all([configPromise, productsPromise])
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadTestimonials = useCallback(() => {
    if (testimonialsRequestedRef.current) return;
    testimonialsRequestedRef.current = true;
    fetch('/api/testimonials')
      .then((r) => r.json())
      .then((t) => {
        setTestimonials(t.testimonials || []);
      })
      .catch(() => {
        testimonialsRequestedRef.current = false;
      });
  }, []);

  // Header style depends on scroll position.
  useEffect(() => {
    const onScroll = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Featured carousel autoplay.
  useEffect(() => {
    const id = setInterval(() => setSlide((s) => s + 1), 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage errors when localStorage is restricted.
    }
  }, [cart]);

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => setToast(null), 3000);
  };

  const addToCart = (product, size, quantity) => {
    setCart((current) => {
      const next = current.map((l) => ({ ...l }));
      const line = next.find((l) => l.productId === product.id && l.size === size);
      if (line) line.quantity = Math.min(10, line.quantity + quantity);
      else next.push({ productId: product.id, slug: product.slug, title: product.title, image: product.image, size, price: product.prices[size], quantity });
      return next;
    });
    trackEvent('add_to_cart', { productId: product.id, size, quantity });
    showToast(`Added “${product.title}” (${size}) to your cart`);
  };

  const updateQuantity = (productId, size, quantity) => {
    setCart((current) => current.map((l) => (l.productId === productId && l.size === size ? { ...l, quantity: Math.max(1, Math.min(10, quantity)) } : l)));
  };

  const removeLine = (productId, size) => {
    setCart((current) => current.filter((l) => !(l.productId === productId && l.size === size)));
  };

  const clearCart = () => setCart([]);

  const value = {
    config, products, productsLoaded, testimonials, loadTestimonials, loading,
    cart, addToCart, updateQuantity, removeLine, clearCart,
    scrollY, slide, setSlide, toast, showToast,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
