import { Route, Routes } from "react-router-dom";
import { Navbar } from "./components/Navbar";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { AuthCallback } from "./pages/AuthCallback";
import { Dashboard } from "./pages/Dashboard";
import { Demo } from "./pages/Demo";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { Playground } from "./pages/Playground";
import { RepoSettings } from "./pages/RepoSettings";
import { ReviewDetail } from "./pages/ReviewDetail";
import { Reviews } from "./pages/Reviews";

export function App() {
  return (
    <>
      <Navbar />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/demo" element={<Demo />} />
          <Route path="/demo/:id" element={<ReviewDetail demo />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/repos/:id" element={<RepoSettings />} />
            <Route path="/reviews" element={<Reviews />} />
            <Route path="/reviews/:id" element={<ReviewDetail />} />
            <Route path="/playground" element={<Playground />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}
