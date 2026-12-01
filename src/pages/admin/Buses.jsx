// src/pages/admin/Buses.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bus, Plus, Edit2, Trash2, Route, Users, Radio, X } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import {
  subscribeToBuses,
  subscribeToRoutes,
  createBus,
  updateBus,
  deleteBus,
  getBusTrackingHealth
} from '../../services/transit';
import { subscribeToStaff, updateStaffMember } from '../../services/workforce';
import { PageHeader } from '../../components/layout/PageHeader';
import { Card, CardHeader, CardTitle, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmModal } from '../../components/ui/ConfirmModal';

const INITIAL_BUS_FORM = {
  number: '',
  registrationNumber: '',
  route: '',
  routeId: '',
  capacity: 45,
  status: 'On Time',
  driverEmail: '',
  conductorEmail: '',
  trackingSource: 'driver_phone',
  trackerId: ''
};

export function AdminBuses() {
  const { showSuccess, showError } = useToast();
  const navigate = useNavigate();
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [staff, setStaff] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBusId, setEditingBusId] = useState(null);
  const [formData, setFormData] = useState(INITIAL_BUS_FORM);
  const [saving, setSaving] = useState(false);
  const [busToDelete, setBusToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const unsubBuses = subscribeToBuses(setBuses);
    const unsubRoutes = subscribeToRoutes(setRoutes);
    const unsubStaff = subscribeToStaff(setStaff);
    return () => {
      unsubBuses();
      unsubRoutes();
      unsubStaff();
    };
  }, []);

  const drivers = staff.filter(s => s.role === 'driver' && s.status !== 'Terminated');
  const conductors = staff.filter(s => s.role === 'conductor' && s.status !== 'Terminated');

  const openCreateModal = () => {
    setEditingBusId(null);
    setFormData(INITIAL_BUS_FORM);
    setIsModalOpen(true);
  };

  const openEditModal = (bus) => {
    setEditingBusId(bus.id);
    const activeDriverEmail = bus.primaryDriver?.email || bus.driverEmail || '';
    const activeConductorEmail = bus.primaryConductor?.email || bus.conductorEmail || '';
    setFormData({
      number: bus.number || '',
      registrationNumber: bus.registrationNumber || '',
      route: bus.route || '',
      routeId: bus.routeId || '',
      capacity: bus.capacity || 45,
      status: bus.status || 'On Time',
      driverEmail: activeDriverEmail,
      conductorEmail: activeConductorEmail,
      trackingSource: bus.tracking?.sourceType || (bus.trackerId ? 'hardware_gps' : 'driver_phone'),
      trackerId: bus.trackerId || bus.tracking?.trackerId || ''
    });
    setIsModalOpen(true);
  };

  const handleRouteSelect = (routeId) => {
    const r = routes.find((item) => item.id === routeId);
    setFormData((prev) => ({
      ...prev,
      routeId,
      route: r ? r.name : prev.route
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.number.trim()) {
      showError('Bus Number is required.');
      return;
    }
    setSaving(true);
    try {
      const selectedDriver = drivers.find(d => d.email.toLowerCase() === (formData.driverEmail || '').toLowerCase());
      const selectedConductor = conductors.find(c => c.email.toLowerCase() === (formData.conductorEmail || '').toLowerCase());

      const busPayload = {
        number: formData.number.trim(),
        registrationNumber: formData.registrationNumber.trim(),
        route: formData.route,
        routeId: formData.routeId,
        capacity: Number(formData.capacity) || 45,
        status: formData.status,
        driver: selectedDriver?.name || '',
        driverName: selectedDriver?.name || '',
        driverEmail: selectedDriver?.email || '',
        driverId: selectedDriver?.email || '',
        phone: selectedDriver?.phone || '',
        driverEmails: selectedDriver?.email ? [selectedDriver.email] : [],
        primaryDriver: selectedDriver ? {
          name: selectedDriver.name,
          email: selectedDriver.email,
          phone: selectedDriver.phone || ''
        } : null,
        conductor: selectedConductor?.name || '',
        conductorName: selectedConductor?.name || '',
        conductorEmail: selectedConductor?.email || '',
        conductorPhone: selectedConductor?.phone || '',
        conductorEmails: selectedConductor?.email ? [selectedConductor.email] : [],
        primaryConductor: selectedConductor ? {
          name: selectedConductor.name,
          email: selectedConductor.email,
          phone: selectedConductor.phone || ''
        } : null,
        sourceType: formData.trackingSource || 'driver_phone',
        trackerId: (formData.trackerId || '').trim(),
        tracking: {
          sourceType: formData.trackingSource || 'driver_phone',
          trackerId: (formData.trackerId || '').trim(),
          isOnline: false
        }
      };

      if (editingBusId) {
        await updateBus(editingBusId, busPayload);
        if (selectedDriver) {
          await updateStaffMember(selectedDriver.email, {
            assignedBus: formData.number.trim(),
            assignedBusId: editingBusId,
            roleTier: 'primary'
          });
        }
        if (selectedConductor) {
          await updateStaffMember(selectedConductor.email, {
            assignedBus: formData.number.trim(),
            assignedBusId: editingBusId,
            roleTier: 'primary'
          });
        }
        showSuccess(`Updated Bus #${formData.number}`);
      } else {
        const newBusId = await createBus(busPayload);
        if (selectedDriver) {
          await updateStaffMember(selectedDriver.email, {
            assignedBus: formData.number.trim(),
            assignedBusId: newBusId,
            roleTier: 'primary'
          });
        }
        if (selectedConductor) {
          await updateStaffMember(selectedConductor.email, {
            assignedBus: formData.number.trim(),
            assignedBusId: newBusId,
            roleTier: 'primary'
          });
        }
        showSuccess(`Registered Bus #${formData.number}`);
      }
      setIsModalOpen(false);
    } catch (err) {
      showError(err.message || 'Failed to save bus');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteBus = async () => {
    if (!busToDelete) return;
    setIsDeleting(true);
    try {
      await deleteBus(busToDelete.id);
      showSuccess(`Removed Bus #${busToDelete.number}`);
      setBusToDelete(null);
    } catch (_) {
      showError('Could not delete bus');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 text-slate-900 font-sans">
      {/* Header */}
      <PageHeader
        title="Fleet Registry & Crew Slots"
        subtitle="Manage campus buses, registration details, dedicated assigned routes, and operational crew"
        badge={
          <Badge variant="primary" dot>
            {buses.length} {buses.length === 1 ? 'Vehicle' : 'Vehicles'}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              icon={Route}
              onClick={() => navigate('/admin/routes')}
              className="flex-1 sm:flex-none"
            >
              Route Network
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={openCreateModal}
              className="flex-1 sm:flex-none"
            >
              Register New Bus
            </Button>
          </div>
        }
      />

      {/* Mobile & Tablet Card View */}
      <div className="md:hidden space-y-3">
        {buses.length === 0 ? (
          <Card>
            <div className="py-10 px-4 text-center text-xs text-slate-400">
              No buses registered yet. Tap &quot;Register New Bus&quot; to add fleet vehicles.
            </div>
          </Card>
        ) : (
          buses.map((bus) => {
            const health = getBusTrackingHealth(bus, 110);
            const pDriver = bus.primaryDriver?.name || bus.driver || 'Unassigned';
            const sDriver = bus.secondaryDriver?.name || '—';
            const pCond = bus.primaryConductor?.name || bus.conductor || 'Unassigned';
            const sCond = bus.secondaryConductor?.name || '—';

            return (
              <Card key={bus.id} className="p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-base text-slate-900 block">Bus #{bus.number}</span>
                    {bus.registrationNumber && (
                      <span className="text-xs text-slate-400 block truncate">{bus.registrationNumber}</span>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <Badge variant={health.isLive ? 'success' : 'danger'} dot>
                      {health.isLive ? 'LIVE' : 'UNAVAILABLE'}
                    </Badge>
                    <span className="block text-[10px] text-slate-400 mt-0.5">
                      {bus.trackerId || bus.tracking?.trackerId
                        ? `Hardware: ${bus.trackerId || bus.tracking?.trackerId}`
                        : health.lastSeenText}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100">
                  <div className="min-w-0">
                    {bus.route ? (
                      <Badge variant="primary" className="max-w-full truncate">{bus.route}</Badge>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openEditModal(bus)}
                        className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        + Assign Route
                      </button>
                    )}
                  </div>
                  <span className="font-bold tabular-nums text-slate-700 shrink-0">
                    {bus.headcount || 0} / {bus.capacity || 45} riders
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50/80 p-2.5 rounded-xl border border-slate-100">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Driver</span>
                    <div className="font-semibold text-slate-800 truncate">P: {pDriver}</div>
                    <div className="text-slate-500 truncate">S: {sDriver}</div>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Conductor</span>
                    <div className="font-semibold text-slate-800 truncate">P: {pCond}</div>
                    <div className="text-slate-500 truncate">S: {sCond}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="xs"
                    icon={Edit2}
                    onClick={() => openEditModal(bus)}
                    className="w-full"
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    icon={Trash2}
                    className="w-full text-rose-600 border-rose-200 hover:bg-rose-50"
                    onClick={() => setBusToDelete(bus)}
                  >
                    Delete
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Desktop Fleet Table */}
      <Card className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Bus # / Reg</th>
                <th className="py-3 px-4">Dedicated Route</th>
                <th className="py-3 px-4">Drivers (Primary / Sub)</th>
                <th className="py-3 px-4">Conductors (Primary / Sub)</th>
                <th className="py-3 px-4">Telemetry Status</th>
                <th className="py-3 px-4">Occupancy</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {buses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                    No buses registered yet. Click "+ Register New Bus" to add fleet vehicles.
                  </td>
                </tr>
              ) : (
                buses.map((bus) => {
                  const health = getBusTrackingHealth(bus, 110);
                  const pDriver = bus.primaryDriver?.name || bus.driver || 'Unassigned';
                  const sDriver = bus.secondaryDriver?.name || '—';
                  const pCond = bus.primaryConductor?.name || bus.conductor || 'Unassigned';
                  const sCond = bus.secondaryConductor?.name || '—';

                  return (
                    <tr key={bus.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-900 block">Bus #{bus.number}</span>
                        {bus.registrationNumber && (
                          <span className="text-xs text-slate-400 block">{bus.registrationNumber}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {bus.route ? (
                          <Badge variant="primary">{bus.route}</Badge>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditModal(bus)}
                            className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                          >
                            + Assign Route
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="primary" className="text-[10px] px-1.5 py-0">P</Badge>
                          <span className="font-semibold text-slate-800">{pDriver}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-slate-500">
                          <Badge variant="neutral" className="text-[10px] px-1.5 py-0">S</Badge>
                          <span>{sDriver}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="primary" className="text-[10px] px-1.5 py-0">P</Badge>
                          <span className="font-semibold text-slate-800">{pCond}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-slate-500">
                          <Badge variant="neutral" className="text-[10px] px-1.5 py-0">S</Badge>
                          <span>{sCond}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <Badge variant={health.isLive ? 'success' : 'danger'} dot>
                          {health.isLive ? 'LIVE' : 'UNAVAILABLE'}
                        </Badge>
                        <span className="block text-[11px] text-slate-400 mt-0.5">
                          {bus.trackerId || bus.tracking?.trackerId
                            ? `HW #${bus.trackerId || bus.tracking?.trackerId} · ${health.lastSeenText}`
                            : health.lastSeenText}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-bold tabular-nums text-slate-800">
                        {bus.headcount || 0} / {bus.capacity || 45}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-2">
                        <Button
                          variant="ghost"
                          size="xs"
                          icon={Edit2}
                          onClick={() => openEditModal(bus)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          icon={Trash2}
                          className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                          onClick={() => setBusToDelete(bus)}
                        >
                          Delete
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

      {/* Add / Edit Bus Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 max-w-md w-full max-h-[90vh] flex flex-col shadow-2xl animate-sheet-up sm:animate-slide-up overflow-hidden">
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300" />
            </div>

            <div className="flex items-center justify-between border-b border-slate-100 px-4 sm:px-6 py-3 sm:py-4 shrink-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                {editingBusId ? `Edit Bus #${formData.number}` : 'Register New Bus'}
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
                    Bus Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.number}
                    onChange={(e) => setFormData({ ...formData, number: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                    placeholder="e.g. 14"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Registration No
                  </label>
                  <input
                    type="text"
                    value={formData.registrationNumber}
                    onChange={(e) => setFormData({ ...formData, registrationNumber: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                    placeholder="MP-09-FA-1234"
                  />
                </div>
              </div>

              {/* Dedicated Route Selection */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Dedicated Assigned Route
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      navigate('/admin/routes');
                    }}
                    className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    Manage Routes →
                  </button>
                </div>
                <select
                  value={formData.routeId || ''}
                  onChange={(e) => handleRouteSelect(e.target.value)}
                  className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800"
                >
                  <option value="">— Select Institutional Route —</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.stops?.length || 0} stops)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Seating Capacity
                  </label>
                  <input
                    type="number"
                    min="10"
                    max="100"
                    value={formData.capacity}
                    onChange={(e) => setFormData({ ...formData, capacity: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Operational Status
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800"
                  >
                    <option value="On Time">On Time</option>
                    <option value="Delayed">Delayed</option>
                    <option value="Breakdown">Breakdown</option>
                    <option value="Maintenance">Maintenance</option>
                  </select>
                </div>
              </div>

              {/* Assigned Crew (Driver & Conductor) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Primary Driver
                  </label>
                  <select
                    value={formData.driverEmail || ''}
                    onChange={(e) => setFormData({ ...formData, driverEmail: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800"
                  >
                    <option value="">— Unassigned —</option>
                    {drivers.map((d) => (
                      <option key={d.email} value={d.email}>
                        {d.name} ({d.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Primary Conductor
                  </label>
                  <select
                    value={formData.conductorEmail || ''}
                    onChange={(e) => setFormData({ ...formData, conductorEmail: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800"
                  >
                    <option value="">— Unassigned —</option>
                    {conductors.map((c) => (
                      <option key={c.email} value={c.email}>
                        {c.name} ({c.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* GPS Source & Hardware Tracker Configuration */}
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    GPS Tracking Source
                  </label>
                  <select
                    value={formData.trackingSource}
                    onChange={(e) => setFormData({ ...formData, trackingSource: e.target.value })}
                    className="w-full px-3 py-2 text-base sm:text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800"
                  >
                    <option value="driver_phone">Driver / Conductor Phone Location</option>
                    <option value="hardware_gps">Dedicated GPS Hardware Device (IMEI / Tracker ID)</option>
                    <option value="hybrid">Hybrid (GPS Hardware + Driver Fallback)</option>
                  </select>
                </div>

                {formData.trackingSource !== 'driver_phone' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Hardware Tracker ID / IMEI *
                    </label>
                    <input
                      type="text"
                      value={formData.trackerId}
                      onChange={(e) => setFormData({ ...formData, trackerId: e.target.value })}
                      className="w-full px-3 py-2 text-base sm:text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900"
                      placeholder="e.g. 358734091234567 or TRK-BUS-14"
                      required={formData.trackingSource === 'hardware_gps'}
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Configure your GPS gateway credentials under Admin → Settings → GPS Hardware.
                    </p>
                  </div>
                )}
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
                  isLoading={saving}
                  className="w-full sm:w-auto"
                >
                  {editingBusId ? 'Update Bus' : 'Register Bus'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Delete Bus Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(busToDelete)}
        onClose={() => setBusToDelete(null)}
        onConfirm={confirmDeleteBus}
        isLoading={isDeleting}
        title="Delete Vehicle"
        message={`Are you sure you want to delete Bus #${busToDelete?.number} from the active fleet? This action cannot be undone.`}
        confirmText="Delete Bus"
        variant="danger"
      />
    </div>
  );
}

export default AdminBuses;