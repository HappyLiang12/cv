import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import './solutions.css';
import SolutionsApp from './SolutionsApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SolutionsApp />
  </StrictMode>
);
