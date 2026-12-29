import CareerForgeAccountPage from '../pages/CareerForgeAccountPage'
import { Route, Routes } from 'react-router-dom'
import { SiteLayout } from '../components/layout/SiteLayout'
import { ComingSoonPage } from '../pages/ComingSoonPage'
import { LandingPage } from '../pages/LandingPage'
import { NotFoundPage } from '../pages/NotFoundPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route index element={<LandingPage />} />
        <Route path="login" element={<CareerForgeAccountPage key="login" page="login" />} />
        <Route path="register" element={<CareerForgeAccountPage key="register" page="register" />} />
        <Route path="verify-email" element={<CareerForgeAccountPage key="verify-email" page="verify-email" />} />
        <Route path="dashboard" element={<CareerForgeAccountPage key="dashboard" page="dashboard" />} />
        <Route path="privacy" element={<ComingSoonPage title="Privacy" />} />
        <Route path="terms" element={<ComingSoonPage title="Terms" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
