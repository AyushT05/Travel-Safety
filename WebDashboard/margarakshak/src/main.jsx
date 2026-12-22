/* eslint-disable react-refresh/only-export-components */
import { lazy, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import './alerts.css'
import './Nearby.css'
import { AuthProvider } from './context/AuthContext.jsx'
import "leaflet/dist/leaflet.css";
import './theme.css' // last: the design system wins ties against component stylesheets

// Public pages and the dashboard load separately, so a visitor on the landing page never downloads the map code.
const SiteLayout = lazy(() => import('./site/SiteLayout.jsx'))
const Landing = lazy(() => import('./site/pages/Landing.jsx'))
const Download = lazy(() => import('./site/pages/Download.jsx'))
const Privacy = lazy(() => import('./site/pages/Legal.jsx').then((m) => ({ default: m.Privacy })))
const Terms = lazy(() => import('./site/pages/Legal.jsx').then((m) => ({ default: m.Terms })))
const About = lazy(() => import('./site/pages/About.jsx'))
const NotFound = lazy(() => import('./site/pages/NotFound.jsx'))
const App = lazy(() => import('./App.jsx'))

function Dashboard() {
  useEffect(() => { document.title = 'Dashboard \u00B7 Margarakshak' }, [])
  return <App />
}

const Loading = () => (
  <div className="auth-loading"><div className="auth-loading-spinner" /></div>
)

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AuthProvider>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<SiteLayout />}>
            <Route index element={<Landing />} />
            <Route path="download" element={<Download />} />
            <Route path="privacy" element={<Privacy />} />
            <Route path="terms" element={<Terms />} />
            <Route path="about" element={<About />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="/dashboard/*" element={<Dashboard />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  </BrowserRouter>
);
