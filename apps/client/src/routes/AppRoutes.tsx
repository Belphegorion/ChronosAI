import React from 'react';
import { Routes, Route } from 'react-router-dom';
import { LandingPage } from '../pages/LandingPage';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage';
import { ResetPasswordPage } from '../pages/ResetPasswordPage';
import { OnboardingPage } from '../pages/OnboardingPage';
import { WorkspacePage } from '../pages/WorkspacePage';
import { SettingsPage } from '../pages/SettingsPage';
import { AcademicCalendarPage } from '../pages/AcademicCalendarPage';
import { TimetableImportPage } from '../pages/TimetableImportPage';
import { TeacherDashboardPage } from '../pages/TeacherDashboardPage';
import { LeaveApprovalsPage } from '../pages/LeaveApprovalsPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import Demo from '../components/ui/demo';
import {
  PublicOnlyRoute,
  OnboardingGuard,
  WorkspaceGuard,
  AdminGuard,
  TeacherPortalGuard,
} from './guards';

export const AppRoutes: React.FC = () => {
  return (
    <Routes>
      {/* Public Landing Page */}
      <Route path="/" element={<LandingPage />} />

      {/* Public Authentication Pages (Gated against active sessions) */}
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/signup"
        element={
          <PublicOnlyRoute>
            <SignupPage />
          </PublicOnlyRoute>
        }
      />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* Onboarding Wizard Routes */}
      <Route
        path="/onboarding/import"
        element={
          <OnboardingGuard>
            <TimetableImportPage onboardingMode />
          </OnboardingGuard>
        }
      />
      <Route
        path="/onboarding"
        element={
          <OnboardingGuard>
            <OnboardingPage />
          </OnboardingGuard>
        }
      />
      <Route
        path="/onboarding/:stepId"
        element={
          <OnboardingGuard>
            <OnboardingPage />
          </OnboardingGuard>
        }
      />

      {/* Teacher Read-Only Self-Service Portal */}
      <Route
        path="/app/teacher"
        element={
          <TeacherPortalGuard>
            <TeacherDashboardPage />
          </TeacherPortalGuard>
        }
      />

      {/* Protected Existing-Timetable Import & Audit Pipeline */}
      <Route
        path="/app/import"
        element={
          <WorkspaceGuard>
            <TimetableImportPage />
          </WorkspaceGuard>
        }
      />

      {/* Protected Settings Area (Admin-Restricted) */}
      <Route
        path="/app/settings"
        element={
          <WorkspaceGuard>
            <AdminGuard>
              <SettingsPage />
            </AdminGuard>
          </WorkspaceGuard>
        }
      />
      <Route
        path="/app/settings/*"
        element={
          <WorkspaceGuard>
            <AdminGuard>
              <SettingsPage />
            </AdminGuard>
          </WorkspaceGuard>
        }
      />

      {/* Protected Academic Workspace */}
      <Route
        path="/app/leaves"
        element={
          <WorkspaceGuard>
            <LeaveApprovalsPage />
          </WorkspaceGuard>
        }
      />
      <Route
        path="/app/calendar"
        element={
          <WorkspaceGuard>
            <AcademicCalendarPage />
          </WorkspaceGuard>
        }
      />
      <Route
        path="/app"
        element={
          <WorkspaceGuard>
            <WorkspacePage />
          </WorkspaceGuard>
        }
      />
      <Route
        path="/app/*"
        element={
          <WorkspaceGuard>
            <WorkspacePage />
          </WorkspaceGuard>
        }
      />

      {/* Component UI Demo Route */}
      <Route path="/demo" element={<Demo />} />

      {/* Fallback 404 Route */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
};
