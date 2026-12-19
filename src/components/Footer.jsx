import React, { useState } from 'react';
import { Link } from 'react-router-dom';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function Newsletter() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) {
      setStatus({ ok: false, text: 'Please enter a valid email address.' });
      return;
    }
    const res = await fetch('/api/newsletter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    setStatus(res.ok ? { ok: true, text: data.message } : { ok: false, text: data.error });
    if (res.ok) setEmail('');
  };

  return (
    <form className="newsletter" onSubmit={submit} noValidate>
      <label htmlFor="newsletter-email" className="form-label">New drops, once a month</label>
      <div className="input-group">
        <input
          id="newsletter-email"
          type="email"
          className="form-control"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          data-testid="newsletter-email"
        />
        <button className="btn btn-dark" type="submit" data-testid="newsletter-submit">Subscribe</button>
      </div>
      {status && (
        <p className={`newsletter-message ${status.ok ? 'ok' : 'error'}`} data-testid="newsletter-message" role="status">
          {status.text}
        </p>
      )}
    </form>
  );
}

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="row g-5">
          <div className="col-lg-4">
            <p className="footer-brand">Lumen Prints</p>
            <p className="footer-text">Generative art from independent artists, printed to order on archival cotton rag paper in our Lisbon studio.</p>
            <div className="footer-social">
              <a href="#instagram" aria-label="Instagram"><i className="fa-brands fa-instagram" aria-hidden="true" /></a>
              <a href="#pinterest" aria-label="Pinterest"><i className="fa-brands fa-pinterest" aria-hidden="true" /></a>
            </div>
          </div>
          <div className="col-6 col-lg-2">
            <p className="footer-heading">Shop</p>
            <ul className="footer-links">
              <li><Link to="/shop?cat=abstract">Abstract</Link></li>
              <li><Link to="/shop?cat=geometric">Geometric</Link></li>
              <li><Link to="/shop?cat=landscape">Landscape</Link></li>
              <li><Link to="/shop">All prints</Link></li>
            </ul>
          </div>
          <div className="col-6 col-lg-2">
            <p className="footer-heading">Help</p>
            <ul className="footer-links">
              <li><a href="#shipping">Shipping</a></li>
              <li><a href="#returns">Returns</a></li>
              <li><a href="#framing">Framing guide</a></li>
              <li><a href="#contact">Contact</a></li>
            </ul>
          </div>
          <div className="col-lg-4">
            <Newsletter />
          </div>
        </div>
        <p className="footer-legal">© {new Date().getFullYear()} Lumen Prints. All rights reserved.</p>
      </div>
    </footer>
  );
}
