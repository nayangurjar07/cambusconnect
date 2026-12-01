// src/pages/owner/Dashboard.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Building2, Plus, ShieldCheck, PauseCircle, Database,
  ExternalLink, ArrowRight, KeyRound, Settings2
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { MetricCard } from '../../components/ui/MetricCard';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { PageHeader } from '../../components/layout/PageHeader';
import { ownerFirebaseConfig, isOwnerFirebaseConfigured } from '../../config/firebase';
import {
  buildSubdomainUrls,
  ensureExistingPrimaryTenantSynced,
  fetchPlatformMetrics
} from '../../services/tenants';

export function OwnerDashboard() {
  const navigate = useNavigate();
  const { ownerProfile } = useAuth();
  const { allTenantsList } = useTenant();

  const [metrics, setMetrics] = useState({
    totalTenants: 0,
    activeTenants: 0,
    activeAdmins: 0
  });
  const [metricsLoading, setMetricsLoading] = useState(true);

  const loadMetrics = useCallback(async () => {
    setMetricsLoading(true);
    try {
      const liveStats = await fetchPlatformMetrics(allTenantsList);
      setMetrics(liveStats);
    } finally {
      setMetricsLoading(false);
    }
  }, [allTenantsList]);

  useEffect(() => {
    ensureExistingPrimaryTenantSynced(ownerProfile?.email).catch((err) => {
      console.warn('[OwnerDashboard] Existing tenant sync notice:', err?.message);
    });
  }, [ownerProfile?.email]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  const dedicatedCount = allTenantsList.filter((t) => Boolean(t.firebaseConfig?.projectId)).length;
  const suspendedCount = Math.max(0, metrics.totalTenants - metrics.activeTenants);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform Overview"
        subtitle="Executive status across all isolated campus workspaces and dedicated Firebase deployments"
        actions={
          <div className="flex items-center gap-2">
            <Link to="/owner/tenants">
              <Button variant="outline" size="sm" icon={KeyRound}>
                Institutes &amp; Keys
              </Button>
            </Link>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => navigate('/owner/tenants?action=new')}
            >
              Add Institute
            </Button>
          </div>
        }
      />

      {/* Real Multi-Tenant KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          title="Active Campuses"
          value={metricsLoading ? '—' : `${metrics.activeTenants} / ${metrics.totalTenants}`}
          subtitle="Live isolated portals"
          icon={Building2}
        />
        <MetricCard
          title="Campus Admins"
          value={metricsLoading ? '—' : metrics.activeAdmins}
          subtitle="Provisioned administrators"
          icon={ShieldCheck}
        />
        <MetricCard
          title="Dedicated Firebases"
          value={metricsLoading ? '—' : dedicatedCount}
          subtitle="Independent DB partitions"
          icon={Database}
        />
        <MetricCard
          title="Suspended Tenants"
          value={metricsLoading ? '—' : suspendedCount}
          subtitle="Paused campus portals"
          icon={PauseCircle}
        />
      </div>

      {/* Control-Plane Status Banner */}
      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border-slate-200">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">Owner Control-Plane Firebase</h3>
              <Badge variant={isOwnerFirebaseConfigured ? 'success' : 'warning'} dot>
                {isOwnerFirebaseConfigured ? 'Connected' : 'Pending'}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Project: <code className="font-mono font-semibold text-slate-700">{ownerFirebaseConfig.projectId || '—'}</code> · Maps &amp; hardware telemetry keys remain isolated from Owner UI.
            </p>
          </div>
        </div>
        <Link to="/owner/settings">
          <Button variant="ghost" size="sm" icon={Settings2}>
            Control-Plane Settings
          </Button>
        </Link>
      </Card>

      {/* Institute Roster Summary Table */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Registered Institutes Summary</h3>
            <p className="text-xs text-slate-500">
              Quick status overview — manage Firebase credentials and Campus Admins under Institutes &amp; Keys
            </p>
          </div>
          <Link
            to="/owner/tenants"
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            Manage All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {allTenantsList.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 space-y-3">
            <p>Syncing existing campus configuration or waiting for first institute...</p>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => navigate('/owner/tenants?action=new')}
            >
              Provision First Institute
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-100 font-semibold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-3">Institute</th>
                  <th className="px-4 py-3">Firebase Project</th>
                  <th className="px-4 py-3">Portal Entry</th>
                  <th className="px-4 py-3">Admins</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {allTenantsList.map((item) => {
                  const urls = buildSubdomainUrls(item.slug || item.id);
                  const isActive = (item.status || 'active').toLowerCase() === 'active';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{item.branding?.name || item.name || item.id}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{item.id}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-blue-700">
                        {item.firebaseConfig?.projectId || 'Not configured'}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">{urls.displayHost}</td>
                      <td className="px-4 py-3 font-semibold">
                        {Array.isArray(item.adminEmails) ? item.adminEmails.length : 0}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={isActive ? 'success' : 'danger'}>
                          {isActive ? 'Active' : 'Suspended'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => navigate(`/owner/tenants?admins=${encodeURIComponent(item.id)}`)}
                        >
                          Admins
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => navigate(`/owner/tenants?edit=${encodeURIComponent(item.id)}`)}
                        >
                          Keys
                        </Button>
                        <a
                          href={urls.launchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline font-semibold"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default OwnerDashboard;
