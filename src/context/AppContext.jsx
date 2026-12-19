import React, { createContext, useContext, useEffect, useState } from 'react';
import _ from 'lodash';
import { trackEvent } from '../lib/analytics.js';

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
  const [config, setConfig] = useState(null);
  const [products, setProducts] = useState([]);
  const [testimonials, setTestimonials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState(readCart);
  const [scrollY, setScrollY] = useState(0);
  const [slide, setSlide] = useState(0);
  const [toast, setToast] = useState(null);

  // Load everything the store needs up front so pages never show partial data.
  useEffect(() => {
    async function load() {
      const cfg = await fetch('/api/config').then((r) => r.json());
      setConfig(cfg);
      const catalogue = await fetch('/api/products').then((r) => r.json());
      setProducts(catalogue.products);
      const t = await fetch('/api/testimonials').then((r) => r.json());
      setTestimonials(t.testimonials);
      setLoading(false);
    }
    load();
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
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  }, [cart]);

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => setToast(null), 3000);
  };

  const addToCart = (product, size, quantity) => {
    setCart((current) => {
      const next = _.cloneDeep(current);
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
    config, products, testimonials, loading,
    cart, addToCart, updateQuantity, removeLine, clearCart,
    scrollY, slide, setSlide, toast, showToast,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
