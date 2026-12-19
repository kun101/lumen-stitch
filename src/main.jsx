import 'core-js/stable';
import 'bootstrap/dist/css/bootstrap.css';
import '@fortawesome/fontawesome-free/css/all.css';
import './styles/app.css';

import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import moment from 'moment';
import 'moment/min/locales';

import App from './App.jsx';
import { AppProvider } from './context/AppContext.jsx';
import { initVendorScripts } from './lib/vendorLoader.js';

moment.locale('en');
initVendorScripts();

ReactDOM.createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AppProvider>
      <App />
    </AppProvider>
  </BrowserRouter>,
);
