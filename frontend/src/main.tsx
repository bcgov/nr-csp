import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import { registerStaleChunkRecovery } from './config/staleChunkRecovery';
import './styles/index.scss';

registerStaleChunkRecovery();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
