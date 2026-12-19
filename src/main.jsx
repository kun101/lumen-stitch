import 'core-js/stable';
import 'bootstrap/dist/css/bootstrap.css';
import './styles/app.css';

import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import moment from 'moment';
import 'moment/min/locales';

import App from './App.jsx';
import { AppProvider } from './context/AppContext.jsx';

moment.locale('en');

ReactDOM.createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AppProvider>
      <App />
    </AppProvider>
  </BrowserRouter>,
);
