// src/pages/admin/Staff.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { UserCheck, Plus, Search, Edit2, Trash2, ShieldCheck, Bus, Phone, CreditCard, X } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import {
  subscribeToStaff,
  createStaffMember,
  updateStaffMember,
  deleteStaffMember,
  validateStaffRoleConflict,
  getStaffRoleLabel
} from '../../services/workforce';
import { subscribeToBuses } from '../../services/transit';
import { PageHeader } from '../../components/layout/PageHeader';
import { Card, CardHeader, CardTitle, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmModal } from '../../components/ui/ConfirmModal';

const INITIAL_FORM = {
  name: '',
  email: '',
  password: '',
  phone: '',
  role: 'driver',
  roleTier: 'primary',
  assignedBus: '',
  assignedBusId: '',
  licenseNumber: '',
  status: 'Active'
};

export function AdminStaff() {
  const { showSuccess, showError } = useToast();
  const [staff, setStaff] = useState([]);
  const [buses, setBuses] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmail, setEditingEmail] = useState(null);
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [saving, setSaving] = useState(false);
  const [memberToTerminate, setMemberToTerminate] = useState(null);
  const [isTerminating, setIsTerminating] = useState(false);

  useEffect(() => {
    const unsubStaff = subscribeToStaff(setStaff);
    const unsubBuses = subscribeToBuses(setBuses);
    return () => {
      unsubStaff();
      unsubBuses();
    };
  }, []);

  // Real-time role & bus slot conflict check
  const conflictCheck = useMemo(() => {
    if (!formData.assignedBus || (formData.role !== 'driver' && formData.role !== 'conductor')) {
      return { hasConflict: false };
    }
    return validateStaffRoleConflict(
      staff,
      formData.assignedBus,
      formData.role,
      formData.roleTier,
      editingEmail
    );
  }, [staff, formData.assignedBus, formData.role, formData.roleTier, editingEmail]);

  // Helper to inspect which slots are already occupied on a selected bus
  const selectedBusOccupancy = useMemo(() => {
    if (!formData.assignedBus) return { primary: null, secondary: null };
    const primaryCheck = validateStaffRoleConflict(
      staff,
      formData.assignedBus,
      formData.role,
      'primary',
      editingEmail
    );
    const secondaryCheck = validateStaffRoleConflict(
      staff,
      formData.assignedBus,
      formData.role,
      'secondary',
      editingEmail
    );
    return {
      primary: primaryCheck.conflictingMember || null,
      secondary: secondaryCheck.conflictingMember || null
    };
  }, [staff, formData.assignedBus, formData.role, editingEmail]);

  const openCreateModal = () => {
    setEditingEmail(null);
    setFormData(INITIAL_FORM);
    setIsModalOpen(true);
  };

  const openEditModal = (member) => {
    setEditingEmail(member.email);
    setFormData({
      name: member.name || '',
      email: member.email || '',
      password: '',
      phone: member.phone || '',
      role: member.role || 'driver',
      roleTier: member.roleTier || 'primary',
      assignedBus: member.assignedBus || '',
      assignedBusId: member.assignedBusId || '',
      licenseNumber: member.licenseNumber || '',
      status: member.status || 'Active'
    });
    setIsModalOpen(true);
  };

  const handleBusChange = (busNumber) => {
    const matchedBus = buses.find((b) => String(b.number) === String(busNumber));
    let nextTier = formData.roleTier;

    if (busNumber && (formData.role === 'driver' || formData.role === 'conductor')) {
      const primaryTaken = validateStaffRoleConflict(
        staff,
        busNumber,
        formData.role,
        'primary',
        editingEmail
      ).hasConflict;
      const secondaryTaken = validateStaffRoleConflict(
        staff,
        busNumber,
        formData.role,
        'secondary',
        editingEmail
      ).hasConflict;

      if (primaryTaken && !secondaryTaken) {
        nextTier = 'secondary';
      } else if (!primaryTaken) {
        nextTier = 'primary';
      }
    }

    setFormData((prev) => ({
      ...prev,
      assignedBus: busNumber,
      assignedBusId: matchedBus?.id || '',
      roleTier: nextTier
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.email.trim()) {
      showError('Name and Email are required.');
      return;
    }
    if (formData.phone && !/^[6-9]\d{9}$/.test(formData.phone.trim())) {
      showError('Please enter a valid 10-digit phone number (starts with 6, 7, 8, or 9).');
      return;
    }
    if (conflictCheck.hasConflict) {
      showError(conflictCheck.message);
      return;
    }

    setSaving(true);
    try {
      if (editingEmail) {
        await updateStaffMember(editingEmail, formData);
        showSuccess(`Updated ${formData.name}`);
      } else {
        await createStaffMember(formData);
        showSuccess(`Added ${formData.name} as ${getStaffRoleLabel(formData.role, formData.roleTier)}`);
      }
      setIsModalOpen(false);
    } catch (err) {
      showError(err.message || 'Failed to save staff member');
    } finally {
      setSaving(false);
    }
  };

  const confirmTerminateMember = async () => {
    if (!memberToTerminate) return;
    setIsTerminating(true);
    try {
      await deleteStaffMember(memberToTerminate.email);
      showSuccess(`Access revoked for ${memberToTerminate.email}`);
      setMemberToTerminate(null);
    } catch (err) {
      showError('Failed to revoke staff member');
    } finally {
      setIsTerminating(false);
    }
  };

  const filteredStaff = staff.filter((s) => {
    const roleLower = (s.role || '').toLowerCase();
    if (roleLower === 'admin' || roleLower === 'superadmin' || roleLower === 'owner') return false;
    if (s.status === 'Terminated' || s.role === 'revoked') return false;
    if (roleFilter !== 'all' && s.role !== roleFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      s.name?.toLowerCase().includes(q) ||
      s.email?.toLowerCase().includes(q) ||
      String(s.assignedBus || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 font-sans text-slate-900">
      {/* Header */}
      <PageHeader
        title="Drivers & Conductors Roster"
        subtitle="Manage assigned transit personnel, primary/secondary crew slots, and vehicle authorizations"
        badge={
          <Badge variant="primary" dot>
            {filteredStaff.length} Active Personnel
          </Badge>
        }
        actions={
          <Button
            variant="primary"
            icon={Plus}
            onClick={openCreateModal}
            className="w-full sm:w-auto"
          >
            Add Driver / Conductor
          </Button>
        }
      />

      {/* Filters Strip */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 w-full sm:w-fit overflow-x-auto">
          {[
            { id: 'all', label: 'All Crew' },
            { id: 'driver', label: 'Drivers' },
            { id: 'conductor', label: 'Conductors' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                roleFilter === tab.id
                  ? 'bg-white text-slate-900 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, or Bus #..."
            className="w-full pl-10 pr-3.5 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900 placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Mobile & Tablet Card Roster View */}
      <div className="md:hidden space-y-3">
        {filteredStaff.length === 0 ? (
          <Card>
            <div className="py-10 px-4 text-center text-xs text-slate-400">
              No active crew members found. Tap &quot;Add Driver / Conductor&quot; to assign personnel.
            </div>
          </Card>
        ) : (
          filteredStaff.map((member) => {
            const tier = member.roleTier || 'primary';
            return (
              <Card key={member.id || member.email} className="p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm text-slate-900 truncate">{member.name || 'Unnamed'}</p>
                    <p className="text-xs text-slate-500 truncate">{member.email}</p>
                  </div>
                  <Badge variant={tier === 'secondary' ? 'warning' : 'primary'} className="shrink-0">
                    {getStaffRoleLabel(member.role, tier)}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100">
                  <div>
                    {member.assignedBus ? (
                      <span className="px-2.5 py-1 bg-blue-50 border border-blue-100 text-blue-700 rounded-lg font-bold text-xs inline-block">
                        Bus #{member.assignedBus}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Unassigned</span>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="font-semibold text-slate-800">{member.phone || '—'}</div>
                    {member.licenseNumber && (
                      <div className="text-[11px] text-slate-400">DL: {member.licenseNumber}</div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="xs"
                    icon={Edit2}
                    onClick={() => openEditModal(member)}
                    className="w-full"
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    icon={Trash2}
                    className="w-full text-rose-600 border-rose-200 hover:bg-rose-50"
                    onClick={() => setMemberToTerminate(member)}
                  >
                    Revoke
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Desktop Operations Roster Table */}
      <Card className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Staff Member</th>
                <th className="py-3 px-4">Role & Tier</th>
                <th className="py-3 px-4">Assigned Bus</th>
                <th className="py-3 px-4">Contact / License</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                    No active crew members found. Click "+ Add Driver / Conductor" to assign personnel.
                  </td>
                </tr>
              ) : (
                filteredStaff.map((member) => {
                  const tier = member.roleTier || 'primary';
                  return (
                    <tr key={member.id || member.email} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-900">{member.name || 'Unnamed'}</p>
                        <p className="text-xs text-slate-500">{member.email}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge variant={tier === 'secondary' ? 'warning' : 'primary'}>
                          {getStaffRoleLabel(member.role, tier)}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums">
                        {member.assignedBus ? (
                          <span className="px-2.5 py-1 bg-blue-50 border border-blue-100 text-blue-700 rounded-lg font-bold text-xs">
                            Bus #{member.assignedBus}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums">
                        <div className="font-semibold text-slate-800">{member.phone || '—'}</div>
                        {member.licenseNumber && (
                          <div className="text-[11px] text-slate-400">DL: {member.licenseNumber}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-2">
                        <Button
                          variant="ghost"
                          size="xs"
                          icon={Edit2}
                          onClick={() => openEditModal(member)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          icon={Trash2}
                          className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                          onClick={() => setMemberToTerminate(member)}
                        >
                          Revoke
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal with Dynamic Bus Dropdown & Role Tier Validation */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl animate-sheet-up sm:animate-slide-up overflow-hidden">
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300" />
            </div>

            <div className="flex items-center justify-between border-b border-slate-100 px-4 sm:px-6 py-3 sm:py-4 shrink-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                {editingEmail ? 'Edit Crew Assignment' : 'Assign New Driver / Conductor'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer transition-colors"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                    placeholder="e.g. Rajesh Sharma"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email (Login ID) *
                  </label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingEmail)}
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900 disabled:bg-slate-50 disabled:text-slate-400"
                    placeholder="driver@cambus.in"
                  />
                </div>
              </div>

              {!editingEmail && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Initial Portal Password *
                  </label>
                  <input
                    type="password"
                    required
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                    placeholder="Minimum 6 characters"
                  />
                </div>
              )}

              {/* Role & Dynamic Bus Number Dropdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Crew Role *
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800"
                  >
                    <option value="driver">Driver</option>
                    <option value="conductor">Conductor</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assign Bus (Live Registry Dropdown)
                  </label>
                  <select
                    value={formData.assignedBus}
                    onChange={(e) => handleBusChange(e.target.value)}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800"
                  >
                    <option value="">— Unassigned —</option>
                    {buses.map((b) => (
                      <option key={b.id} value={b.number}>
                        Bus #{b.number} ({b.route || 'No Route'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Primary vs Secondary Tier Selector */}
              {(formData.role === 'driver' || formData.role === 'conductor') && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Assignment Slot (Prevents Crew Clash)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {['primary', 'secondary'].map((tier) => {
                      const occupiedBy =
                        tier === 'primary'
                          ? selectedBusOccupancy.primary
                          : selectedBusOccupancy.secondary;
                      const isSelected = formData.roleTier === tier;

                      return (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setFormData({ ...formData, roleTier: tier })}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            isSelected
                              ? 'border-blue-500 bg-blue-50 text-blue-900 shadow-2xs'
                              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <div className="text-xs font-bold uppercase tracking-wider">
                            {tier === 'primary'
                              ? `Primary ${formData.role}`
                              : `Secondary (Sub) ${formData.role}`}
                          </div>
                          <div
                            className={`text-[11px] mt-0.5 truncate ${
                              isSelected ? 'text-blue-700' : 'text-slate-400'
                            }`}
                          >
                            {occupiedBy
                              ? `Occupied: ${occupiedBy.name || occupiedBy.email}`
                              : 'Slot Available'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Live Conflict Warning */}
              {conflictCheck.hasConflict && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs">
                  <strong>Slot Conflict:</strong> {conflictCheck.message}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                    placeholder="+91 9876543210"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    License / Badge ID
                  </label>
                  <input
                    type="text"
                    value={formData.licenseNumber}
                    onChange={(e) => setFormData({ ...formData, licenseNumber: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                    placeholder="MP-09-XXXX"
                  />
                </div>
              </div>

              <div className="flex flex-wrap-reverse sm:flex-nowrap justify-end gap-2 pt-3 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsModalOpen(false)}
                  className="w-full sm:w-auto"
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  type="submit"
                  disabled={saving || conflictCheck.hasConflict}
                  isLoading={saving}
                  className="w-full sm:w-auto"
                >
                  {editingEmail ? 'Update Assignment' : 'Save Crew Member'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Revoke Staff Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(memberToTerminate)}
        onClose={() => setMemberToTerminate(null)}
        onConfirm={confirmTerminateMember}
        isLoading={isTerminating}
        title="Revoke Staff Access"
        message={`Are you sure you want to revoke access and terminate ${memberToTerminate?.name || memberToTerminate?.email}? Their crew assignments and account access will be immediately suspended.`}
        confirmText="Revoke Access"
        variant="danger"
      />
    </div>
  );
}

export default AdminStaff;