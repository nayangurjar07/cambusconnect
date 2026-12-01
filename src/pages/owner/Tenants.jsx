// src/pages/owner/Tenants.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Building2, Plus, ShieldCheck, Globe, Copy, Check, Search,
  UserPlus, UserX, UserCheck, Settings2, PauseCircle, PlayCircle,
  KeyRound, ExternalLink, Database, RefreshCw, Eye, EyeOff
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/layout/PageHeader';
import { useToast } from '../../contexts/ToastContext';
import {
  buildSubdomainUrls,
  normalizeSlug,
  ensureExistingPrimaryTenantSynced,
  provisionTenantWithAdmin,
  updateTenantConfig,
  updateTenantStatus,
  subscribeToTenantAdmins,
  establishTenantAdmin,
  syncExistingCampusAdmins,
  setTenantAdminActive
} from '../../services/tenants';
import { generateSecurePassword } from '../../services/students';

const INITIAL_TENANT_FORM = {
  name: '',
  shortName: '',
  slug: '',
  emailDomains: '',
  primaryColor: '#2563eb',
  customDomain: '',
  logoUrl: '',
  adminName: '',
  adminEmail: '',
  adminPassword: '',
  linkExistingAdmin: false,
  firebaseConfig: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: '',
    databaseURL: ''
  }
};

export function OwnerTenants() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { ownerProfile } = useAuth();
  const user = ownerProfile;
  const { allTenantsList } = useTenant();
  const { showSuccess, showError } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'suspended'

  // Create Tenant + Admin Modal
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [formData, setFormData] = useState(INITIAL_TENANT_FORM);
  const [creating, setCreating] = useState(false);
  const [provisionReceipt, setProvisionReceipt] = useState(null);
  const [copiedId, setCopiedId] = useState('');

  // Edit Campus + Firebase Modal
  const [editingTenant, setEditingTenant] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    shortName: '',
    emailDomains: '',
    primaryColor: '#2563eb',
    customDomain: '',
    logoUrl: '',
    firebaseConfig: {
      apiKey: '',
      authDomain: '',
      projectId: '',
      storageBucket: '',
      messagingSenderId: '',
      appId: '',
      databaseURL: ''
    }
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Manage Campus Admins Modal
  const [adminModalTenant, setAdminModalTenant] = useState(null);
  const [tenantAdmins, setTenantAdmins] = useState([]);
  const [newAdminForm, setNewAdminForm] = useState({
    name: '',
    email: '',
    password: '',
    linkExisting: false
  });
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [syncAdminEmail, setSyncAdminEmail] = useState('');
  const [syncAdminPassword, setSyncAdminPassword] = useState('');
  const [showSyncPassword, setShowSyncPassword] = useState(false);
  const [syncingAdmins, setSyncingAdmins] = useState(false);

  // Confirm status actions
  const [confirmState, setConfirmState] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    ensureExistingPrimaryTenantSynced(user?.email).catch(() => {});
  }, [user?.email]);

  const openAddTenantModal = () => {
    setFormData({
      ...INITIAL_TENANT_FORM,
      adminPassword: generateSecurePassword(12)
    });
    setSlugTouched(false);
    setProvisionReceipt(null);
    setIsRegisterOpen(true);
  };

  const openEditTenantModal = (t) => {
    setEditingTenant(t);
    setEditForm({
      name: t.branding?.name || t.name || '',
      shortName: t.branding?.shortName || t.shortName || '',
      emailDomains: Array.isArray(t.emailDomains) ? t.emailDomains.join(', ') : '',
      primaryColor: t.branding?.colors?.primary || '#2563eb',
      customDomain: t.customDomain || '',
      logoUrl: t.branding?.logoUrl || '',
      firebaseConfig: {
        apiKey: t.firebaseConfig?.apiKey || '',
        authDomain: t.firebaseConfig?.authDomain || '',
        projectId: t.firebaseConfig?.projectId || '',
        storageBucket: t.firebaseConfig?.storageBucket || '',
        messagingSenderId: t.firebaseConfig?.messagingSenderId || '',
        appId: t.firebaseConfig?.appId || '',
        databaseURL: t.firebaseConfig?.databaseURL || ''
      }
    });
  };

  const openAdminsModal = (t) => {
    setAdminModalTenant(t);
    setSyncAdminEmail('');
    setSyncAdminPassword('');
    setShowSyncPassword(false);
    setNewAdminForm({
      name: '',
      email: '',
      password: generateSecurePassword(12),
      linkExisting: false
    });
  };

  // Handle deep-link actions from Overview (?action=new, ?edit=<slug>, ?admins=<slug>)
  useEffect(() => {
    const action = searchParams.get('action');
    const editSlug = searchParams.get('edit');
    const adminsSlug = searchParams.get('admins');

    if (action === 'new') {
      openAddTenantModal();
      setSearchParams({}, { replace: true });
    } else if (editSlug && allTenantsList.length > 0) {
      const target = allTenantsList.find((t) => t.id === editSlug);
      if (target) {
        openEditTenantModal(target);
        setSearchParams({}, { replace: true });
      }
    } else if (adminsSlug && allTenantsList.length > 0) {
      const target = allTenantsList.find((t) => t.id === adminsSlug);
      if (target) {
        openAdminsModal(target);
        setSearchParams({}, { replace: true });
      }
    }
  }, [searchParams, allTenantsList, setSearchParams]);

  // Live subscribe to selected campus admins
  useEffect(() => {
    if (!adminModalTenant?.id) {
      setTenantAdmins([]);
      return;
    }
    const unsub = subscribeToTenantAdmins(adminModalTenant.id, setTenantAdmins);
    return () => unsub();
  }, [adminModalTenant]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTenantsList.filter((item) => {
      const st = (item.status || 'active').toLowerCase();
      if (statusFilter === 'active' && st !== 'active') return false;
      if (statusFilter === 'suspended' && st === 'active') return false;
      if (!q) return true;
      const name = (item.branding?.name || item.name || '').toLowerCase();
      const short = (item.branding?.shortName || item.shortName || '').toLowerCase();
      const pid = (item.firebaseConfig?.projectId || '').toLowerCase();
      const domains = Array.isArray(item.emailDomains) ? item.emailDomains.join(' ').toLowerCase() : '';
      return (
        item.id.toLowerCase().includes(q) ||
        name.includes(q) ||
        short.includes(q) ||
        pid.includes(q) ||
        domains.includes(q)
      );
    });
  }, [allTenantsList, searchQuery, statusFilter]);

  const copyText = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
      showSuccess('Copied to clipboard');
    } catch {
      showError('Copy failed — please copy manually');
    }
  };

  const handleCreateTenantSubmit = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const result = await provisionTenantWithAdmin(formData, user?.email);
      const urls = buildSubdomainUrls(result.tenant.slug);
      setProvisionReceipt({
        slug: result.tenant.slug,
        name: result.tenant.name,
        launchUrl: urls.launchUrl,
        displayHost: urls.displayHost,
        adminEmail: result.adminEmail,
        adminPassword: formData.linkExistingAdmin ? '(Existing password retained)' : formData.adminPassword
      });
      showSuccess(`Institute "${result.tenant.shortName}" and Admin "${result.adminEmail}" provisioned.`);
    } catch (err) {
      showError(err.message || 'Failed to provision tenant.');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEditTenant = async (e) => {
    e.preventDefault();
    if (!editingTenant) return;
    setSavingEdit(true);
    try {
      await updateTenantConfig(editingTenant.id, editForm);
      showSuccess(`Updated institute "${editForm.shortName}" configuration.`);
      setEditingTenant(null);
    } catch (err) {
      showError(err.message || 'Failed updating institute.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddCampusAdmin = async (e) => {
    e.preventDefault();
    if (!adminModalTenant) return;
    setAddingAdmin(true);
    try {
      const created = await establishTenantAdmin(adminModalTenant.id, newAdminForm, user?.email);
      showSuccess(`Campus Admin ${created.email} established for ${adminModalTenant.shortName || adminModalTenant.id}.`);
      setNewAdminForm({
        name: '',
        email: '',
        password: generateSecurePassword(12),
        linkExisting: false
      });
    } catch (err) {
      showError(err.message || 'Failed establishing campus admin.');
    } finally {
      setAddingAdmin(false);
    }
  };

  const handleSyncAdmins = async (e) => {
    e.preventDefault();
    if (!adminModalTenant) return;
    setSyncingAdmins(true);
    try {
      const synced = await syncExistingCampusAdmins(
        adminModalTenant.id,
        syncAdminEmail,
        syncAdminPassword,
        user?.email
      );
      showSuccess(`Synced ${synced.length} existing admin account(s) from ${adminModalTenant.shortName || adminModalTenant.id}.`);
      setSyncAdminEmail('');
      setSyncAdminPassword('');
    } catch (err) {
      showError(err.message || 'Failed syncing existing campus admins.');
    } finally {
      setSyncingAdmins(false);
    }
  };

  const executeConfirm = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      if (confirmState.type === 'tenant-status') {
        await updateTenantStatus(confirmState.tenant.id, confirmState.nextStatus);
        showSuccess(
          confirmState.nextStatus === 'suspended'
            ? `Institute "${confirmState.tenant.shortName}" suspended.`
            : `Institute "${confirmState.tenant.shortName}" reactivated.`
        );
      } else if (confirmState.type === 'admin-status') {
        await setTenantAdminActive(confirmState.admin.email, confirmState.active, adminModalTenant?.id);
        showSuccess(
          confirmState.active
            ? `Restored admin access for ${confirmState.admin.email}.`
            : `Revoked admin access for ${confirmState.admin.email}.`
        );
      }
      setConfirmState(null);
    } catch (err) {
      showError(err.message || 'Action failed.');
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Institutes, Firebase & Admin Keys"
        subtitle="Provision new educational institutes, configure dedicated Firebase projects, and manage Campus Administrators"
        actions={
          <Button variant="primary" size="sm" icon={Plus} onClick={openAddTenantModal}>
            Add Institute &amp; Admin
          </Button>
        }
      />

      {/* Search & Filter Bar */}
      <Card className="p-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by institute name, slug, domain, or Firebase project ID..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white"
            />
          </div>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
            {[
              { id: 'all', label: `All (${allTenantsList.length})` },
              {
                id: 'active',
                label: `Active (${allTenantsList.filter((t) => (t.status || 'active') === 'active').length})`
              },
              {
                id: 'suspended',
                label: `Suspended (${allTenantsList.filter((t) => (t.status || 'active') !== 'active').length})`
              }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  statusFilter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Institute Cards */}
      {filteredTenants.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <Building2 className="w-9 h-9 text-slate-400 mx-auto" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {allTenantsList.length === 0 ? 'No Institutes Provisioned Yet' : 'No Matching Institutes'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
              {allTenantsList.length === 0
                ? 'Provision your first institute with its own dedicated Firebase project and Campus Admin account.'
                : 'Try adjusting your search query or status filter.'}
            </p>
          </div>
          {allTenantsList.length === 0 && (
            <Button variant="primary" size="sm" icon={Plus} onClick={openAddTenantModal}>
              Add First Institute
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredTenants.map((item) => {
            const isSuspended = (item.status || 'active').toLowerCase() !== 'active';
            const urls = buildSubdomainUrls(item.slug || item.id);
            const accent = item.branding?.colors?.primary || '#2563eb';

            return (
              <Card key={item.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-10 h-10 rounded-xl text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs"
                      style={{ backgroundColor: accent }}
                    >
                      {(item.branding?.shortName || item.shortName || item.id).slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-slate-900 text-sm truncate">
                        {item.branding?.name || item.name || item.id}
                      </h4>
                      <p className="text-xs text-slate-500 truncate">
                        Domains: {Array.isArray(item.emailDomains) && item.emailDomains.length > 0 ? item.emailDomains.join(', ') : 'None configured'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.isPrimaryDefault && <Badge variant="info">Primary</Badge>}
                    {isSuspended ? (
                      <Badge variant="danger">Suspended</Badge>
                    ) : (
                      <Badge variant="success">Active</Badge>
                    )}
                  </div>
                </div>

                {/* Portal & Firebase Credentials Summary */}
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 flex items-center gap-1 shrink-0">
                      <Globe className="w-3.5 h-3.5" /> Portal URL:
                    </span>
                    <div className="flex items-center gap-1 min-w-0">
                      <code className="font-mono text-slate-800 truncate">{urls.displayHost}</code>
                      <button
                        type="button"
                        onClick={() => copyText(`url-${item.id}`, urls.launchUrl)}
                        className="p-1 text-slate-400 hover:text-blue-600 rounded cursor-pointer"
                        title="Copy portal launch URL"
                      >
                        {copiedId === `url-${item.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 flex items-center gap-1 shrink-0">
                      <Database className="w-3.5 h-3.5" /> Firebase Project:
                    </span>
                    <code className="font-mono font-semibold text-blue-700 truncate">
                      {item.firebaseConfig?.projectId || 'Not configured'}
                    </code>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Campus Code / Slug:</span>
                    <code className="font-mono font-semibold text-slate-800">{item.id}</code>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Assigned Admins:</span>
                    <span className="font-semibold text-slate-800 truncate max-w-[200px]">
                      {Array.isArray(item.adminEmails) && item.adminEmails.length > 0
                        ? `${item.adminEmails.length} (${item.adminEmails[0]})`
                        : '0 configured'}
                    </span>
                  </div>
                </div>

                {/* Action Controls */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      icon={UserPlus}
                      onClick={() => openAdminsModal(item)}
                    >
                      Admins
                    </Button>
                    <Button variant="ghost" size="sm" icon={Settings2} onClick={() => openEditTenantModal(item)}>
                      Firebase &amp; Config
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={isSuspended ? PlayCircle : PauseCircle}
                      onClick={() =>
                        setConfirmState({
                          type: 'tenant-status',
                          tenant: item,
                          nextStatus: isSuspended ? 'active' : 'suspended'
                        })
                      }
                    >
                      {isSuspended ? 'Activate' : 'Suspend'}
                    </Button>
                  </div>

                  <a
                    href={urls.launchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 px-2.5 py-1.5 rounded-lg hover:bg-blue-50"
                    title="Open campus login portal"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open Login
                  </a>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* MODAL 1: Provision New Institute + Dedicated Firebase + Admin */}
      <Modal
        isOpen={isRegisterOpen}
        onClose={() => setIsRegisterOpen(false)}
        title="Provision New Institute &amp; Admin"
        subtitle="Creates an isolated institute with its own Firebase project and initial Campus Admin account"
        size="lg"
      >
        {provisionReceipt ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
              <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                <ShieldCheck className="w-5 h-5" />
                Institute &amp; Administrator Ready
              </div>
              <p className="text-xs text-emerald-700">
                Save or share the onboarding credentials below securely.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Campus Portal URL:</span>
                <code className="font-mono font-semibold text-blue-700 break-all">{provisionReceipt.launchUrl}</code>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Portal Path:</span>
                <code className="font-mono font-semibold text-slate-800">{provisionReceipt.displayHost}</code>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Admin Email:</span>
                <code className="font-mono font-semibold text-slate-800">{provisionReceipt.adminEmail}</code>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Temporary Password:</span>
                <code className="font-mono font-semibold text-slate-900">{provisionReceipt.adminPassword}</code>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                icon={Copy}
                onClick={() =>
                  copyText(
                    'receipt',
                    `Campus: ${provisionReceipt.name}\nPortal URL: ${provisionReceipt.launchUrl}\nAdmin Email: ${provisionReceipt.adminEmail}\nPassword: ${provisionReceipt.adminPassword}`
                  )
                }
              >
                Copy Onboarding Info
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={ExternalLink}
                onClick={() => {
                  const targetUrl = provisionReceipt.launchUrl;
                  setIsRegisterOpen(false);
                  if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
                }}
              >
                Open Campus Login
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateTenantSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Institution Full Name"
                placeholder="e.g. Prestige Institute of Management"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
              />
              <Input
                label="Short Code / Acronym"
                placeholder="e.g. PIMR"
                value={formData.shortName}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormData((prev) => ({
                    ...prev,
                    shortName: val,
                    slug: slugTouched ? prev.slug : normalizeSlug(val)
                  }));
                }}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Input
                  label="Campus Code / Portal Slug"
                  placeholder="e.g. pimr"
                  value={formData.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setFormData({ ...formData, slug: normalizeSlug(e.target.value) });
                  }}
                  required
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Portal: <code className="font-mono text-blue-700">{buildSubdomainUrls(formData.slug || 'campus').displayHost}</code>
                </p>
              </div>
              <Input
                label="Official Email Domains (comma-separated)"
                placeholder="e.g. pimrindore.ac.in"
                value={formData.emailDomains}
                onChange={(e) => setFormData({ ...formData, emailDomains: e.target.value })}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Brand Accent Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={formData.primaryColor}
                    onChange={(e) => setFormData({ ...formData, primaryColor: e.target.value })}
                    className="w-11 h-10 p-1 rounded-xl border border-slate-200 cursor-pointer bg-white"
                  />
                  <input
                    type="text"
                    value={formData.primaryColor}
                    onChange={(e) => setFormData({ ...formData, primaryColor: e.target.value })}
                    className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono uppercase"
                  />
                </div>
              </div>
              <Input
                label="Custom Domain (optional)"
                placeholder="e.g. transit.university.edu"
                value={formData.customDomain}
                onChange={(e) => setFormData({ ...formData, customDomain: e.target.value })}
              />
            </div>

            {/* Dedicated Institute Firebase Configuration */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Dedicated Institute Firebase Configuration
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Each new institute must use its own separate Firebase project. Existing campus Firebases cannot be reused.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Firebase Project ID"
                  placeholder="e.g. pimr-cambus-prod"
                  value={formData.firebaseConfig.projectId}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      firebaseConfig: { ...formData.firebaseConfig, projectId: e.target.value }
                    })
                  }
                  required
                />
                <Input
                  label="Firebase API Key"
                  placeholder="AIzaSy..."
                  value={formData.firebaseConfig.apiKey}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      firebaseConfig: { ...formData.firebaseConfig, apiKey: e.target.value }
                    })
                  }
                  required
                />
                <Input
                  label="Auth Domain"
                  placeholder="e.g. pimr-cambus-prod.firebaseapp.com"
                  value={formData.firebaseConfig.authDomain}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      firebaseConfig: { ...formData.firebaseConfig, authDomain: e.target.value }
                    })
                  }
                  required
                />
                <Input
                  label="App ID"
                  placeholder="1:123456789:web:abcdef"
                  value={formData.firebaseConfig.appId}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      firebaseConfig: { ...formData.firebaseConfig, appId: e.target.value }
                    })
                  }
                  required
                />
                <Input
                  label="Storage Bucket (optional)"
                  placeholder="e.g. pimr-cambus-prod.firebasestorage.app"
                  value={formData.firebaseConfig.storageBucket}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      firebaseConfig: { ...formData.firebaseConfig, storageBucket: e.target.value }
                    })
                  }
                />
                <Input
                  label="Messaging Sender ID (optional)"
                  placeholder="e.g. 1234567890"
                  value={formData.firebaseConfig.messagingSenderId}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      firebaseConfig: { ...formData.firebaseConfig, messagingSenderId: e.target.value }
                    })
                  }
                />
              </div>
              <Input
                label="Realtime Database URL (optional)"
                placeholder="https://pimr-cambus-prod-default-rtdb.firebaseio.com"
                value={formData.firebaseConfig.databaseURL}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    firebaseConfig: { ...formData.firebaseConfig, databaseURL: e.target.value }
                  })
                }
              />
            </div>

            {/* Admin Establishment Section */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Initial Campus Administrator Account
                </h4>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.linkExistingAdmin}
                    onChange={(e) => setFormData({ ...formData, linkExistingAdmin: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Link existing Auth user
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Admin Full Name"
                  placeholder="e.g. Transport Coordinator"
                  value={formData.adminName}
                  onChange={(e) => setFormData({ ...formData, adminName: e.target.value })}
                  required
                />
                <Input
                  label="Admin Email"
                  type="email"
                  placeholder="e.g. admin@campus.edu"
                  value={formData.adminEmail}
                  onChange={(e) => setFormData({ ...formData, adminEmail: e.target.value })}
                  required
                />
              </div>

              {!formData.linkExistingAdmin && (
                <div className="flex items-end gap-2">
                  <Input
                    label="Temporary Password (min 8 chars)"
                    type="text"
                    name="new-tenant-admin-pass"
                    autoComplete="off"
                    value={formData.adminPassword}
                    onChange={(e) => setFormData({ ...formData, adminPassword: e.target.value })}
                    className="flex-1"
                    required
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon={KeyRound}
                    onClick={() => setFormData({ ...formData, adminPassword: generateSecurePassword(12) })}
                    className="h-[42px] shrink-0"
                  >
                    Generate
                  </Button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button type="button" variant="ghost" size="sm" onClick={() => setIsRegisterOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" isLoading={creating}>
                Initialize Institute &amp; Admin
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 2: Edit Campus & Dedicated Firebase Credentials */}
      <Modal
        isOpen={Boolean(editingTenant)}
        onClose={() => setEditingTenant(null)}
        title={`Institute & Firebase: ${editingTenant?.branding?.shortName || editingTenant?.shortName || editingTenant?.id || ''}`}
        subtitle={`Campus Slug: ${editingTenant?.id || ''}`}
        size="lg"
      >
        <form onSubmit={handleSaveEditTenant} className="space-y-4">
          <Input
            label="Institution Full Name"
            value={editForm.name}
            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Short Code"
              value={editForm.shortName}
              onChange={(e) => setEditForm({ ...editForm, shortName: e.target.value })}
              required
            />
            <Input
              label="Allowed Email Domains (comma-separated)"
              placeholder="e.g. indoreinstitute.com"
              value={editForm.emailDomains}
              onChange={(e) => setEditForm({ ...editForm, emailDomains: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Brand Accent Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={editForm.primaryColor}
                  onChange={(e) => setEditForm({ ...editForm, primaryColor: e.target.value })}
                  className="w-11 h-[42px] p-1 rounded-xl border border-slate-200 cursor-pointer bg-white shrink-0"
                />
                <input
                  type="text"
                  value={editForm.primaryColor}
                  onChange={(e) => setEditForm({ ...editForm, primaryColor: e.target.value })}
                  className="flex-1 h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono uppercase text-slate-800"
                />
              </div>
            </div>
            <Input
              label="Custom Domain (optional)"
              placeholder="e.g. transit.university.edu"
              value={editForm.customDomain}
              onChange={(e) => setEditForm({ ...editForm, customDomain: e.target.value })}
            />
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Dedicated Institute Firebase Credentials
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Firebase Project ID"
                value={editForm.firebaseConfig?.projectId || ''}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    firebaseConfig: { ...editForm.firebaseConfig, projectId: e.target.value }
                  })
                }
              />
              <Input
                label="Firebase API Key"
                value={editForm.firebaseConfig?.apiKey || ''}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    firebaseConfig: { ...editForm.firebaseConfig, apiKey: e.target.value }
                  })
                }
              />
              <Input
                label="Auth Domain"
                value={editForm.firebaseConfig?.authDomain || ''}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    firebaseConfig: { ...editForm.firebaseConfig, authDomain: e.target.value }
                  })
                }
              />
              <Input
                label="App ID"
                value={editForm.firebaseConfig?.appId || ''}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    firebaseConfig: { ...editForm.firebaseConfig, appId: e.target.value }
                  })
                }
              />
              <Input
                label="Storage Bucket (optional)"
                value={editForm.firebaseConfig?.storageBucket || ''}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    firebaseConfig: { ...editForm.firebaseConfig, storageBucket: e.target.value }
                  })
                }
              />
              <Input
                label="Messaging Sender ID (optional)"
                value={editForm.firebaseConfig?.messagingSenderId || ''}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    firebaseConfig: { ...editForm.firebaseConfig, messagingSenderId: e.target.value }
                  })
                }
              />
            </div>
            <Input
              label="Realtime Database URL (optional)"
              value={editForm.firebaseConfig?.databaseURL || ''}
              onChange={(e) =>
                setEditForm({
                  ...editForm,
                  firebaseConfig: { ...editForm.firebaseConfig, databaseURL: e.target.value }
                })
              }
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditingTenant(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={savingEdit}>
              Save Institute Config
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL 3: Establish & Manage Campus Admins */}
      <Modal
        isOpen={Boolean(adminModalTenant)}
        onClose={() => setAdminModalTenant(null)}
        title={`Campus Admins — ${adminModalTenant?.branding?.shortName || adminModalTenant?.id || ''}`}
        subtitle="Add, verify, or revoke Campus Administrators restricted to this institute Firebase"
        size="lg"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Assigned Administrators ({tenantAdmins.length})
            </h4>
            {tenantAdmins.length === 0 ? (
              <p className="text-xs text-slate-500 p-3 bg-slate-50 rounded-xl border border-slate-200">
                No administrators recorded in Owner Control Plane for this institute yet. Add or link an existing admin below.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {tenantAdmins.map((adm) => {
                  const isActive = adm.role !== 'revoked' && adm.status !== 'Terminated';
                  return (
                    <div key={adm.id} className="p-3 bg-white flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">{adm.name || adm.email}</div>
                        <div className="text-xs text-slate-500 font-mono truncate">{adm.email}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge variant={isActive ? 'success' : 'danger'}>
                          {isActive ? 'Active Admin' : 'Revoked'}
                        </Badge>
                        <Button
                          variant={isActive ? 'outline' : 'secondary'}
                          size="sm"
                          icon={isActive ? UserX : UserCheck}
                          onClick={() =>
                            setConfirmState({
                              type: 'admin-status',
                              admin: adm,
                              active: !isActive
                            })
                          }
                        >
                          {isActive ? 'Revoke' : 'Restore'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <form onSubmit={handleSyncAdmins} autoComplete="off" className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Import Existing Admins from Campus Firebase
              </h4>
            </div>
            <p className="text-[11px] text-slate-500">
              Sign in once with an existing Campus Admin credential for this institute (never your Platform Owner login) to import all admins dynamically.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Input
                label="Campus Admin Email"
                type="text"
                inputMode="email"
                name="campus-sync-admin-email"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                placeholder={
                  Array.isArray(adminModalTenant?.emailDomains) && adminModalTenant.emailDomains[0]
                    ? `admin@${adminModalTenant.emailDomains[0]}`
                    : 'admin@campus.edu'
                }
                value={syncAdminEmail}
                onChange={(e) => setSyncAdminEmail(e.target.value)}
                required
              />
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Campus Admin Password
                </label>
                <div className="relative flex items-center">
                  <input
                    type={showSyncPassword ? 'text' : 'password'}
                    name="campus-sync-admin-secret"
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    placeholder="Enter campus admin password"
                    value={syncAdminPassword}
                    onChange={(e) => setSyncAdminPassword(e.target.value)}
                    className="w-full text-base sm:text-sm bg-white/70 border border-slate-200 text-slate-900 shadow-[0_1px_4px_rgba(0,0,0,0.04)] rounded-xl py-2.5 pl-4 pr-10 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 focus:bg-white"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowSyncPassword((v) => !v)}
                    className="absolute right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label={showSyncPassword ? 'Hide password' : 'Show password'}
                  >
                    {showSyncPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" variant="outline" size="sm" icon={RefreshCw} isLoading={syncingAdmins}>
                Sync Admins from Campus
              </Button>
            </div>
          </form>

          <form onSubmit={handleAddCampusAdmin} autoComplete="off" className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Establish Campus Admin
              </h4>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newAdminForm.linkExisting}
                  onChange={(e) => setNewAdminForm({ ...newAdminForm, linkExisting: e.target.checked })}
                  className="rounded border-slate-300 text-blue-600"
                />
                Link existing Auth account
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Full Name"
                name="campus-establish-name"
                autoComplete="off"
                placeholder="e.g. Fleet Manager"
                value={newAdminForm.name}
                onChange={(e) => setNewAdminForm({ ...newAdminForm, name: e.target.value })}
                required
              />
              <Input
                label="Admin Email"
                type="text"
                inputMode="email"
                name="campus-establish-email"
                autoComplete="off"
                data-lpignore="true"
                placeholder={
                  Array.isArray(adminModalTenant?.emailDomains) && adminModalTenant.emailDomains[0]
                    ? `manager@${adminModalTenant.emailDomains[0]}`
                    : 'e.g. manager@campus.edu'
                }
                value={newAdminForm.email}
                onChange={(e) => setNewAdminForm({ ...newAdminForm, email: e.target.value })}
                required
              />
            </div>

            {!newAdminForm.linkExisting && (
              <div className="flex items-end gap-2">
                <Input
                  label="Temporary Password"
                  type="text"
                  name="campus-establish-password"
                  autoComplete="off"
                  value={newAdminForm.password}
                  onChange={(e) => setNewAdminForm({ ...newAdminForm, password: e.target.value })}
                  className="flex-1"
                  required
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  icon={KeyRound}
                  onClick={() => setNewAdminForm({ ...newAdminForm, password: generateSecurePassword(12) })}
                  className="h-[42px] shrink-0"
                >
                  Generate
                </Button>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setAdminModalTenant(null)}>
                Close
              </Button>
              <Button type="submit" variant="primary" size="sm" icon={UserPlus} isLoading={addingAdmin}>
                Establish Admin
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Confirm Status Modal */}
      <ConfirmModal
        isOpen={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        onConfirm={executeConfirm}
        isLoading={confirmBusy}
        variant={
          confirmState?.nextStatus === 'suspended' || confirmState?.active === false ? 'danger' : 'primary'
        }
        title={
          confirmState?.type === 'tenant-status'
            ? confirmState?.nextStatus === 'suspended'
              ? `Suspend ${confirmState?.tenant?.shortName || ''}?`
              : `Reactivate ${confirmState?.tenant?.shortName || ''}?`
            : confirmState?.active === false
            ? 'Revoke Admin Access?'
            : 'Restore Admin Access?'
        }
        message={
          confirmState?.type === 'tenant-status'
            ? confirmState?.nextStatus === 'suspended'
              ? `Students, drivers, and admins on "${confirmState?.tenant?.id || ''}" will be blocked from signing in until reactivated.`
              : `This restores portal login and live operations for "${confirmState?.tenant?.id || ''}".`
            : confirmState?.active === false
            ? `This immediately terminates administrative privileges for ${confirmState?.admin?.email || ''}.`
            : `This restores campus administrative access for ${confirmState?.admin?.email || ''}.`
        }
        confirmText={
          confirmState?.nextStatus === 'suspended' || confirmState?.active === false ? 'Confirm & Revoke' : 'Confirm'
        }
      />
    </div>
  );
}

export default OwnerTenants;
