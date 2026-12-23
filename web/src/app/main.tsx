import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/fonts.css';
import '../index.css';
import { useMotionTier } from '../logic/motionTier';
import AppKakas from './AppKakas';

function Root() {
  useMotionTier();
  return <AppKakas />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
