// src/pages/owner/Settings.jsx
import React from 'react';
import { Shield, Database, KeyRound, Building2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/layout/PageHeader';
import { ownerFirebaseConfig, isOwnerFirebaseConfigured } from '../../config/firebase';
import { useTenant } from '../../contexts/TenantContext';
import { getTenantAdminSummary } from '../../services/tenants';

export function OwnerSettings() {
  const { allTenantsList } = useTenant();

  const firebaseInfo = {
    projectId: ownerFirebaseConfig.projectId || 'Not configured yet',
    authDomain: ownerFirebaseConfig.authDomain || '—',
    storageBucket: ownerFirebaseConfig.storageBucket || '—',
    messagingSenderId: ownerFirebaseConfig.messagingSenderId || '—',
    appId: ownerFirebaseConfig.appId || '—',
  };

  const ConfigRow = ({ label, value }) => (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 py-2.5 border-b border-slate-100 last:border-0">
      <span className="text-xs font-semibold text-slate-500 sm:w-44 shrink-0">{label}</span>
      <code className="text-xs font-mono text-slate-800 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 truncate w-full sm:w-auto sm:max-w-[320px]">
        {value}
      </code>
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      <PageHeader
        title="Owner Platform Settings"
        subtitle="Control-plane Firebase isolation and institute credential governance — Maps & hardware keys remain private"
        actions={
          <Badge variant="warning" dot>
            Owner Only
          </Badge>
        }
      />

      {/* Owner Control-Plane Firebase (Non-secret identifiers only) */}
      <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)] border border-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-5 h-5 text-blue-600 shrink-0" />
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 uppercase tracking-wider sm:tracking-widest truncate">
              Owner Control-Plane Firebase
            </h3>
          </div>
          <Badge variant={isOwnerFirebaseConfigured ? 'success' : 'warning'} dot className="shrink-0">
            {isOwnerFirebaseConfigured ? 'Owner Firebase Live' : 'Pending Setup'}
          </Badge>
        </div>

        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-start gap-3">
          <Shield className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
          <p className="text-xs text-slate-600 leading-relaxed min-w-0">
            Owner Control Plane stores only tenant Firebase credentials and Campus Admin registries.
            Google Maps keys are strictly server-managed and are never shown in any portal UI.
            Each campus manages its own GPS hardware trackers inside its own Admin console.
          </p>
        </div>

        <div className="divide-y divide-slate-100">
          <ConfigRow label="Owner Project ID" value={firebaseInfo.projectId} />
          <ConfigRow label="Auth Domain" value={firebaseInfo.authDomain} />
          <ConfigRow label="Storage Bucket" value={firebaseInfo.storageBucket} />
          <ConfigRow label="Messaging Sender ID" value={firebaseInfo.messagingSenderId} />
          <ConfigRow label="App ID" value={firebaseInfo.appId} />
        </div>
      </div>

      {/* Tenant Firebase & Admin Credentials Summary */}
      <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)] border border-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-5 h-5 text-blue-600 shrink-0" />
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 uppercase tracking-wider sm:tracking-widest truncate">
              Provisioned Institutes &amp; Admin Credentials
            </h3>
          </div>
          <Link to="/owner/tenants">
            <Button variant="outline" size="sm" icon={Building2}>
              Manage in Institutes &amp; Keys
            </Button>
          </Link>
        </div>

        {allTenantsList.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No institutes registered in the Owner Firebase yet. Add an institute from Institutes &amp; Keys.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {allTenantsList.map((t) => {
              const adminSummary = getTenantAdminSummary(t);
              const swatch = t.branding?.colors?.primary || '#2563eb';
              return (
              <div key={t.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-3 h-3 rounded-full shrink-0 border border-slate-200" style={{ backgroundColor: swatch }} />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">{t.branding?.name || t.name || t.id}</div>
                    <div className="text-slate-500 font-mono truncate">
                      Firebase: {t.firebaseConfig?.projectId || 'Not linked'} · Admins: {adminSummary.emails.join(', ') || 'None'}
                    </div>
                  </div>
                </div>
                <Badge variant={(t.status || 'active') === 'active' ? 'success' : 'danger'}>
                  {t.status || 'active'}
                </Badge>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default OwnerSettings;
