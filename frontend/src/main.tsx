import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import { registerReleaseUpdateReload } from './config/releaseUpdate';
import { registerStaleChunkRecovery } from './config/staleChunkRecovery';
import './styles/index.scss';

registerStaleChunkRecovery();
registerReleaseUpdateReload();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
