import React, { Suspense, lazy, useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './context/AppContext.jsx';
import Header from './components/Header.jsx';
import PromoBanner from './components/PromoBanner.jsx';
import Footer from './components/Footer.jsx';
import Toast from './components/Toast.jsx';
import FullPageLoader from './components/FullPageLoader.jsx';

const Home = lazy(() => import('./pages/Home.jsx'));
const Shop = lazy(() => import('./pages/Shop.jsx'));
const Product = lazy(() => import('./pages/Product.jsx'));
const Cart = lazy(() => import('./pages/Cart.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));

const routeFallback = (
  <div className="container page-spinner" role="status">
    <div className="spinner-border" aria-hidden="true" />
    <span className="visually-hidden">Loading…</span>
  </div>
);

export default function App() {
  const { loading } = useApp();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  if (loading) return <FullPageLoader />;

  return (
    <>
      <PromoBanner />
      <Header />
      <main id="main">
        <Suspense fallback={routeFallback}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/shop" element={<Shop />} />
            <Route path="/product/:slug" element={<Product />} />
            <Route path="/cart" element={<Cart />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
      <Toast />
    </>
  );
}
