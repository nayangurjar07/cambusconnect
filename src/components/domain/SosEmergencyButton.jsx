// src/components/domain/SosEmergencyButton.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ShieldAlert, PhoneCall, CheckCircle2, Clock, Loader2, X, MapPin } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { useToast } from '../../contexts/ToastContext';
import {
  triggerSosAlert,
  subscribeToOwnSosAlert,
  getRemainingSosCooldownMs,
  getStoredOwnSosAlert,
  saveStoredOwnSosAlert
} from '../../services/sos';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

const HOLD_DURATION_MS = 2000;

export function SosEmergencyButton({ activeBus = null, variant = 'banner', className = '' }) {
  const { user, profile, currentUser } = useAuth();
  const { tenantKey } = useTenant();
  const { showSuccess, showError } = useToast();

  const uid = currentUser?.uid || profile?.email || user?.email || '';
  const effectiveTenant = profile?.tenantId || tenantKey || 'default';

  const [holding, setHolding] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0); // 0..100
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cooldownSecs, setCooldownSecs] = useState(() =>
    Math.ceil(getRemainingSosCooldownMs(uid) / 1000)
  );
  const [ownAlert, setOwnAlert] = useState(null);
  const [activeRecord, setActiveRecord] = useState(() =>
    getStoredOwnSosAlert(uid)
  );

  const holdStartRef = useRef(0);
  const rafRef = useRef(null);
  const triggeredThisPressRef = useRef(false);

  // Sync cooldown countdown & stored alert across uid changes
  useEffect(() => {
    setActiveRecord(getStoredOwnSosAlert(uid));
    const refresh = () => {
      const ms = getRemainingSosCooldownMs(uid);
      setCooldownSecs(Math.ceil(ms / 1000));
    };
    refresh();
    const timer = setInterval(refresh, 500);
    return () => clearInterval(timer);
  }, [uid]);

  // Listen to sender's own alertId single-doc for "Admin Acknowledged" / "Resolved" status
  useEffect(() => {
    if (!activeRecord?.alertId) {
      setOwnAlert(null);
      return () => {};
    }
    const unsub = subscribeToOwnSosAlert(
      activeRecord.alertId,
      activeRecord.firestoreTenantId || effectiveTenant,
      (docData) => {
        setOwnAlert(docData);
      },
      () => {}
    );
    return () => unsub();
  }, [activeRecord?.alertId, activeRecord?.firestoreTenantId, effectiveTenant]);

  const stopHoldLoop = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    setHoldProgress(0);
  }, []);

  useEffect(() => () => stopHoldLoop(), [stopHoldLoop]);

  const handleDispatch = useCallback(async () => {
    if (submitting || cooldownSecs > 0) return;
    setSubmitting(true);
    setConfirmOpen(false);
    try {
      const dispatched = await triggerSosAlert({ user, profile, activeBus });
      setActiveRecord({
        alertId: dispatched.id,
        firestoreTenantId: dispatched.tenantId,
        rtdbTenantId: dispatched.rtdbTenantId,
        createdAtMs: dispatched.timestamp
      });
      setCooldownSecs(60);
      showSuccess('Emergency SOS sent to Campus Transport Admin.');
    } catch (err) {
      const updatedCd = Math.ceil(getRemainingSosCooldownMs(uid) / 1000);
      if (updatedCd > 0) setCooldownSecs(updatedCd);
      showError(err?.message || 'Could not dispatch SOS alert. Call emergency desk directly.');
    } finally {
      setSubmitting(false);
    }
  }, [submitting, cooldownSecs, user, profile, activeBus, showSuccess, showError, uid]);

  const handlePointerDown = (e) => {
    if (submitting || cooldownSecs > 0) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    triggeredThisPressRef.current = false;
    holdStartRef.current = Date.now();
    setHolding(true);

    const step = () => {
      const elapsed = Date.now() - holdStartRef.current;
      const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
      setHoldProgress(pct);
      if (elapsed >= HOLD_DURATION_MS) {
        triggeredThisPressRef.current = true;
        stopHoldLoop();
        handleDispatch();
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const handlePointerUpOrLeave = (openModalOnQuickTap = false) => {
    if (!holding) return;
    const elapsed = Date.now() - holdStartRef.current;
    stopHoldLoop();
    if (openModalOnQuickTap && !triggeredThisPressRef.current && elapsed < 350 && !submitting && cooldownSecs <= 0) {
      setConfirmOpen(true);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!submitting && cooldownSecs <= 0) {
        setConfirmOpen(true);
      }
    }
  };

  const dismissResolvedBanner = () => {
    saveStoredOwnSosAlert(uid, null);
    setActiveRecord(null);
    setOwnAlert(null);
  };

  const busLabel = activeBus?.number || profile?.assignedBusNumber || profile?.busNumber || 'Current Route';

  const statusPill = ownAlert ? (
    ownAlert.status === 'acknowledged' ? (
      <div className="mt-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="font-semibold truncate">
            Admin Acknowledged{ownAlert.acknowledgedByName ? ` (${ownAlert.acknowledgedByName})` : ''} · Help notified
          </span>
        </div>
      </div>
    ) : ownAlert.status === 'resolved' ? (
      <div className="mt-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-semibold truncate">SOS Alert Resolved by Admin</span>
        </div>
        <button
          type="button"
          onClick={dismissResolvedBanner}
          className="p-0.5 rounded text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          aria-label="Dismiss resolved SOS banner"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    ) : (
      <div className="mt-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping shrink-0" />
        <span className="font-semibold truncate">
          SOS Active · Waiting for Campus Admin response
        </span>
      </div>
    )
  ) : null;

  return (
    <div className={className}>
      {variant === 'compact' ? (
        <div className="flex flex-col items-end gap-1.5">
          <button
            type="button"
            onPointerDown={handlePointerDown}
            onPointerUp={() => handlePointerUpOrLeave(true)}
            onPointerLeave={() => handlePointerUpOrLeave(false)}
            onPointerCancel={() => handlePointerUpOrLeave(false)}
            onKeyDown={handleKeyDown}
            disabled={submitting || cooldownSecs > 0}
            aria-label="Emergency SOS (Hold 2 seconds or press Enter to confirm)"
            className={`relative overflow-hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all select-none touch-none cursor-pointer ${
              cooldownSecs > 0
                ? 'bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed'
                : 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm shadow-rose-500/25 active:scale-95'
            }`}
          >
            {holding && (
              <span
                className="absolute inset-y-0 left-0 bg-rose-900/45 transition-none pointer-events-none"
                style={{ width: `${holdProgress}%` }}
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : cooldownSecs > 0 ? (
                <Clock className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              <span>
                {submitting
                  ? 'Sending...'
                  : holding
                  ? 'Hold 2s...'
                  : cooldownSecs > 0
                  ? `SOS (${cooldownSecs}s)`
                  : 'Emergency SOS'}
              </span>
            </span>
          </button>
          {ownAlert && variant === 'compact' && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                ownAlert.status === 'acknowledged'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : ownAlert.status === 'resolved'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {ownAlert.status === 'acknowledged'
                ? 'Admin Acknowledged'
                : ownAlert.status === 'resolved'
                ? 'SOS Resolved'
                : 'SOS Active'}
            </span>
          )}
        </div>
      ) : (
        <div className="bg-white border border-rose-200/90 rounded-2xl p-3.5 sm:p-4 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-sm font-bold text-slate-900">
                    Emergency SOS Alert
                  </span>
                  <span className="text-[10px] font-mono font-semibold uppercase px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                    Bus #{busLabel}
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                  Press &amp; hold for <strong className="text-slate-700">2 seconds</strong> (or tap to confirm) to share live GPS with Campus Transport Admin.
                </p>
              </div>
            </div>

            <button
              type="button"
              onPointerDown={handlePointerDown}
              onPointerUp={() => handlePointerUpOrLeave(true)}
              onPointerLeave={() => handlePointerUpOrLeave(false)}
              onPointerCancel={() => handlePointerUpOrLeave(false)}
              onKeyDown={handleKeyDown}
              disabled={submitting || cooldownSecs > 0}
              className={`relative overflow-hidden px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 select-none touch-none cursor-pointer flex items-center justify-center gap-2 min-w-[164px] ${
                cooldownSecs > 0
                  ? 'bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed'
                  : 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm shadow-rose-500/20 active:scale-[0.98]'
              }`}
            >
              {holding && (
                <span
                  className="absolute inset-y-0 left-0 bg-rose-900/45 transition-none pointer-events-none"
                  style={{ width: `${holdProgress}%` }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : cooldownSecs > 0 ? (
                  <Clock className="w-4 h-4" />
                ) : (
                  <PhoneCall className="w-4 h-4" />
                )}
                <span>
                  {submitting
                    ? 'Dispatching SOS...'
                    : holding
                    ? 'Keep Holding (2s)...'
                    : cooldownSecs > 0
                    ? `Cooldown ${cooldownSecs}s`
                    : 'Hold 2s for SOS'}
                </span>
              </span>
            </button>
          </div>
          {statusPill}
        </div>
      )}

      {/* 1-Tap Confirm Modal for quick taps & keyboard accessibility */}
      <Modal
        isOpen={confirmOpen}
        onClose={() => !submitting && setConfirmOpen(false)}
        size="sm"
        title="Confirm Emergency SOS Alert"
        subtitle="Only trigger this during a genuine safety, medical, or transit emergency."
      >
        <div className="space-y-4 text-xs sm:text-sm text-slate-700">
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-rose-800">
              <MapPin className="w-4 h-4 shrink-0" />
              <span>Automatic Telemetry Shared Immediately</span>
            </div>
            <p className="text-xs text-rose-900/90 leading-relaxed">
              Sending this SOS immediately alerts your campus Transport Admin with your name, role, phone number, assigned{' '}
              <strong className="font-mono">Bus #{busLabel}</strong>, and current GPS coordinates (falling back to bus RTDB GPS if device GPS is off). A 60-second cooldown applies.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon={ShieldAlert}
              loading={submitting}
              onClick={handleDispatch}
            >
              Send Emergency SOS
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default SosEmergencyButton;
