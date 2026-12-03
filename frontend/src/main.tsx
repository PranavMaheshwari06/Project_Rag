import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router'
// design styles first: component stylesheets imported by App must come later in the cascade
import './design/tokens.css'
import './design/fonts.css'
import './design/base.css'
import './design/motion.css'
import App from './App'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
