import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { LOGO_WIDTHS, webpSrcSet } from '../lib/images.js';
import Icon from './Icon.jsx';

export default function Header() {
  const { cart, scrollY } = useApp();
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <header className={`site-header ${scrollY > 40 ? 'is-scrolled' : ''}`}>
      <div className="container d-flex align-items-center justify-content-between">
        <Link to="/" className="brand" aria-label="Lumen Prints home">
          <img
            src="/images/logo.png"
            srcSet={webpSrcSet('/images/logo.png', LOGO_WIDTHS)}
            sizes="36px"
            alt=""
            width={36}
            height={36}
            decoding="async"
            className="brand-logo"
          />
          <span>Lumen Prints</span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/shop">Shop</NavLink>
          <NavLink to="/cart" className="cart-link" data-testid="cart-link">
            <Icon name="bag-shopping" /> Cart
            <span className="badge rounded-pill cart-count" data-testid="cart-count">{count}</span>
          </NavLink>
        </nav>
      </div>
    </header>
  );
}
