import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { trackEvent } from '../lib/analytics.js';
import { getBootstrappedConfig } from '../lib/bootstrap.js';

const CatalogContext = createContext(null);
const CartStateContext = createContext(null);
const CartActionsContext = createContext(null);
const ToastStateContext = createContext(null);
const ToastActionsContext = createContext(null);

export const useCatalog = () => useContext(CatalogContext);
export const useCart = () => useContext(CartStateContext);
export const useCartActions = () => useContext(CartActionsContext);
export const useToast = () => useContext(ToastStateContext);
export const useToastActions = () => useContext(ToastActionsContext);

const CART_KEY = 'lumen-cart';

function readCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY) || '[]');
  } catch {
    return [];
  }
}

export function CatalogProvider({ children }) {
  const [config, setConfig] = useState(getBootstrappedConfig);
  const [products, setProducts] = useState([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [testimonials, setTestimonials] = useState([]);
  const [loading, setLoading] = useState(true);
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

  const value = useMemo(
    () => ({ config, products, productsLoaded, testimonials, loadTestimonials, loading }),
    [config, products, productsLoaded, testimonials, loadTestimonials, loading],
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timeoutRef = useRef(null);

  useEffect(() => () => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
    }
  }, []);

  const showToast = useCallback((message) => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
    }
    setToast(message);
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      setToast(null);
    }, 3000);
  }, []);

  const stateValue = useMemo(() => ({ toast }), [toast]);
  const actionsValue = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastActionsContext.Provider value={actionsValue}>
      <ToastStateContext.Provider value={stateValue}>
        {children}
      </ToastStateContext.Provider>
    </ToastActionsContext.Provider>
  );
}

export function CartProvider({ children }) {
  const [cart, setCart] = useState(readCart);
  const { showToast } = useToastActions();

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage errors when localStorage is restricted.
    }
  }, [cart]);

  const addToCart = useCallback((product, size, quantity) => {
    setCart((current) => {
      const next = current.map((l) => ({ ...l }));
      const line = next.find((l) => l.productId === product.id && l.size === size);
      if (line) line.quantity = Math.min(10, line.quantity + quantity);
      else next.push({ productId: product.id, slug: product.slug, title: product.title, image: product.image, size, price: product.prices[size], quantity });
      return next;
    });
    trackEvent('add_to_cart', { productId: product.id, size, quantity });
    showToast(`Added “${product.title}” (${size}) to your cart`);
  }, [showToast]);

  const updateQuantity = useCallback((productId, size, quantity) => {
    setCart((current) => current.map((l) => (l.productId === productId && l.size === size ? { ...l, quantity: Math.max(1, Math.min(10, quantity)) } : l)));
  }, []);

  const removeLine = useCallback((productId, size) => {
    setCart((current) => current.filter((l) => !(l.productId === productId && l.size === size)));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const stateValue = useMemo(() => ({ cart }), [cart]);
  const actionsValue = useMemo(
    () => ({ addToCart, updateQuantity, removeLine, clearCart }),
    [addToCart, updateQuantity, removeLine, clearCart],
  );

  return (
    <CartActionsContext.Provider value={actionsValue}>
      <CartStateContext.Provider value={stateValue}>
        {children}
      </CartStateContext.Provider>
    </CartActionsContext.Provider>
  );
}

export function AppProvider({ children }) {
  return (
    <CatalogProvider>
      <ToastProvider>
        <CartProvider>{children}</CartProvider>
      </ToastProvider>
    </CatalogProvider>
  );
}
