import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ShieldCheck, ArrowLeft, Users, Clock, Sliders } from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const { user, institution } = useAuth();

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col">
      <header className="border-b border-hairline bg-surface px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <Link
            to="/app"
            className="flex items-center space-x-1.5 text-xs font-semibold text-secondary hover:text-primary transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Workspace</span>
          </Link>
          <span className="text-muted">/</span>
          <span className="text-xs font-bold text-primary">Institutional Settings</span>
        </div>
        <div className="flex items-center space-x-2 text-xs font-mono text-muted">
          <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          <span>Role: {user?.role}</span>
        </div>
      </header>

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-primary">
            Settings &amp; Institutional Governance
          </h1>
          <p className="text-xs text-secondary mt-1">
            Manage academic parameters, time structures, faculty rosters, and RBAC users for{' '}
            <span className="font-semibold text-primary">{institution?.name || 'Your University'}</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="border border-hairline bg-surface p-5 rounded-xl shadow-sm">
            <div className="flex items-center space-x-2.5 mb-2">
              <Clock className="h-4 w-4 text-muted" aria-hidden="true" />
              <h2 className="text-sm font-bold text-primary">Time Grid &amp; Recesses</h2>
            </div>
            <p className="text-xs text-secondary leading-relaxed">
              Configure teaching days (Mon–Sat), period slot minutes (30–60m), and campus-wide break intervals.
            </p>
            <div className="mt-4 pt-3 border-t border-hairline text-[10px] font-mono text-muted">
              Active: 5 Days &bull; 60m Slots
            </div>
          </div>

          <div className="border border-hairline bg-surface p-5 rounded-xl shadow-sm">
            <div className="flex items-center space-x-2.5 mb-2">
              <Users className="h-4 w-4 text-muted" aria-hidden="true" />
              <h2 className="text-sm font-bold text-primary">User Governance &amp; RBAC</h2>
            </div>
            <p className="text-xs text-secondary leading-relaxed">
              Issue secure single-use email invitations for HODs, Coordinators, and Viewers with departmental scoping.
            </p>
            <div className="mt-4 pt-3 border-t border-hairline text-[10px] font-mono text-muted">
              Admin: {user?.email}
            </div>
          </div>

          <div className="border border-hairline bg-surface p-5 rounded-xl shadow-sm">
            <div className="flex items-center space-x-2.5 mb-2">
              <Sliders className="h-4 w-4 text-muted" aria-hidden="true" />
              <h2 className="text-sm font-bold text-primary">CP-SAT Parameters</h2>
            </div>
            <p className="text-xs text-secondary leading-relaxed">
              Adjust solver timeout limits, maximum solver workers, and default soft constraint weighting multipliers.
            </p>
            <div className="mt-4 pt-3 border-t border-hairline text-[10px] font-mono text-muted">
              Timeout: 30s &bull; Workers: 8
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
