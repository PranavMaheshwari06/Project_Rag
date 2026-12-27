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
    {/* Check keeps its choices in the address: a delayed update would undo a tick for a moment and lose one of two quick ones */}
    <BrowserRouter useTransitions={false}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
