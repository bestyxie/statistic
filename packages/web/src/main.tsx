import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { MessageProvider } from './components/ui/Message'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MessageProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </MessageProvider>
  </StrictMode>,
)
