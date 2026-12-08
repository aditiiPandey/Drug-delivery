import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui/States';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { PatientsPage } from './pages/PatientsPage';
import { PatientProfilePage } from './pages/PatientProfilePage';
import { DiagnosticTestsPage } from './pages/DiagnosticTestsPage';
import { TestResultsPage } from './pages/TestResultsPage';
import { ToxicityAnalysisPage } from './pages/ToxicityAnalysisPage';
import { HealthAnalyticsPage } from './pages/HealthAnalyticsPage';
import { ReportsPage } from './pages/ReportsPage';
import { ReportDetailPage } from './pages/ReportDetailPage';
import { MedicalHistoryPage } from './pages/MedicalHistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import { DevSecurityPage } from './pages/DevSecurityPage';

function ProtectedRoute({
  children,
  adminOnly = false,
  developerOnly = false,
}: {
  children: React.ReactNode;
  adminOnly?: boolean;
  developerOnly?: boolean;
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] p-6">
        <LoadingState message="Verifying clinical session..." />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'developer' && !user.mfaVerified) {
    return <Navigate to="/login" replace />;
  }
  if (adminOnly && user.role !== 'admin') return <Navigate to="/" replace />;
  if (developerOnly && (user.role !== 'developer' || !user.mfaVerified)) {
    return <Navigate to="/" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patients"
            element={
              <ProtectedRoute>
                <PatientsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patients/:patientId"
            element={
              <ProtectedRoute>
                <PatientProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/tests"
            element={
              <ProtectedRoute>
                <DiagnosticTestsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/results"
            element={
              <ProtectedRoute>
                <TestResultsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/toxicity"
            element={
              <ProtectedRoute>
                <ToxicityAnalysisPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/analytics"
            element={
              <ProtectedRoute>
                <HealthAnalyticsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedRoute>
                <ReportsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports/:reportId"
            element={
              <ProtectedRoute>
                <ReportDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/history"
            element={
              <ProtectedRoute>
                <MedicalHistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute adminOnly>
                <SettingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dev-security"
            element={
              <ProtectedRoute developerOnly>
                <DevSecurityPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
