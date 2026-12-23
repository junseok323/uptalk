import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { HwpHost } from './HwpViewer.jsx'
import './styles.css'
import './theme.js'

createRoot(document.getElementById('root')).render(<><App /><HwpHost /></>)
