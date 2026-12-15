/// <reference types="@commercetools-frontend/application-config/client" />

import { createRoot } from 'react-dom/client';
import EntryPoint from './components/entry-point';

createRoot(document.getElementById('app')!).render(<EntryPoint />);
