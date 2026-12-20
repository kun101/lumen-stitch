import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart, useCartActions, useCatalog } from '../context/AppContext.jsx';
import Icon from '../components/Icon.jsx';
import { trackEvent } from '../lib/analytics.js';
import { SIZE_LABELS, formatPrice } from '../lib/format.js';
import { PRODUCT_WIDTHS, webpSrcSet } from '../lib/images.js';

export default function Cart() {
  const { config } = useCatalog();
  const { cart } = useCart();
  const { updateQuantity, removeLine, clearCart } = useCartActions();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = 'Your cart — Lumen Prints';
  }, []);

  const subtotal = cart.reduce((sum, l) => sum + l.price * l.quantity, 0);
  const freeShippingThreshold = config?.freeShippingThreshold ?? 100;
  const shippingFlatRate = config?.shippingFlatRate ?? 8;
  const shipping = subtotal >= freeShippingThreshold || subtotal === 0 ? 0 : shippingFlatRate;

  const checkout = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: cart.map(({ productId, size, quantity }) => ({ productId, size, quantity })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      trackEvent('purchase', { orderId: data.orderId, total: data.total });
      setOrder(data);
      clearCart();
    } catch (e) {
      setError(e.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (order) {
    return (
      <div className="container cart-page">
        <div className="order-confirmation" data-testid="order-confirmation">
          <Icon name="circle-check" />
          <h1>Thank you!</h1>
          <p>
            Your order <strong data-testid="order-id">{order.orderId}</strong> is confirmed. Total paid: {formatPrice(order.total)}.
          </p>
          <Link to="/shop" className="btn btn-dark">Keep browsing</Link>
        </div>
      </div>
    );
  }

  if (!cart.length) {
    return (
      <div className="container cart-page">
        <div className="empty-cart" data-testid="empty-cart">
          <Icon name="bag-shopping" />
          <h1>Your cart is empty</h1>
          <p>Find something you love in the shop.</p>
          <Link to="/shop" className="btn btn-dark">Browse prints</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container cart-page">
      <h1>Your cart</h1>
      <div className="row g-5">
        <div className="col-lg-8">
          <ul className="cart-lines">
            {cart.map((line) => (
              <li className="cart-line" key={`${line.productId}-${line.size}`} data-testid="cart-line">
                <img
                  src={line.image}
                  srcSet={webpSrcSet(line.image, PRODUCT_WIDTHS)}
                  sizes="(max-width: 767px) 72px, 96px"
                  alt=""
                  width={96}
                  height={96}
                  loading="lazy"
                  decoding="async"
                  className="cart-thumb"
                />
                <div className="cart-line-info">
                  <Link to={`/product/${line.slug}`} className="cart-line-title">{line.title}</Link>
                  <p className="text-muted">{line.size} · {SIZE_LABELS[line.size]} · {formatPrice(line.price)}</p>
                  <button type="button" className="btn btn-link p-0 remove-line" onClick={() => removeLine(line.productId, line.size)} data-testid="remove-line">
                    Remove
                  </button>
                </div>
                <div className="qty-control">
                  <button type="button" aria-label="Decrease quantity" onClick={() => updateQuantity(line.productId, line.size, line.quantity - 1)} data-testid="qty-decrease">−</button>
                  <span data-testid="line-quantity">{line.quantity}</span>
                  <button type="button" aria-label="Increase quantity" onClick={() => updateQuantity(line.productId, line.size, line.quantity + 1)} data-testid="qty-increase">+</button>
                </div>
                <p className="cart-line-total" data-testid="line-total">{formatPrice(line.price * line.quantity)}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className="col-lg-4">
          <div className="cart-summary">
            <h2>Summary</h2>
            <dl>
              <div><dt>Subtotal</dt><dd data-testid="cart-subtotal">{formatPrice(subtotal)}</dd></div>
              <div><dt>Shipping</dt><dd data-testid="cart-shipping">{shipping === 0 ? 'Free' : formatPrice(shipping)}</dd></div>
              <div className="total"><dt>Total</dt><dd data-testid="cart-total">{formatPrice(subtotal + shipping)}</dd></div>
            </dl>
            {subtotal < freeShippingThreshold && (
              <p className="small text-muted">Add {formatPrice(freeShippingThreshold - subtotal)} more for free shipping.</p>
            )}
            {error && <p className="text-danger" role="alert">{error}</p>}
            <button type="button" className="btn btn-dark btn-lg w-100" onClick={checkout} disabled={submitting} data-testid="checkout-button">
              {submitting ? 'Placing order…' : 'Checkout'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
