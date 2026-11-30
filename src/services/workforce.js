// src/services/workforce.js
import {
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  createSecondaryAuthUser,
  getActiveTenantKey,
  tenantCollection,
  tenantDoc
} from '../config/firebase';

const STAFF_ROLES = new Set(['driver', 'conductor', 'staff', 'admin']);

// ==========================================
// STAFF & USERS
// ==========================================

export function subscribeToStaff(onUpdate, onError) {
  const tenantKey = getActiveTenantKey();
  const usersCol = collection(db, 'users');
  const q =
    tenantKey && tenantKey !== 'default'
      ? query(usersCol, where('tenantId', '==', tenantKey))
      : query(usersCol, where('role', 'in', ['driver', 'conductor', 'staff', 'admin']));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((u) => {
          const r = String(u.role || '').toLowerCase();
          const uTenant = String(u.tenantId || 'default').toLowerCase();
          return STAFF_ROLES.has(r) && uTenant === tenantKey;
        });
      onUpdate(list);
    },
    (err) => {
      console.error('Error subscribing to staff:', err);
      if (onError) onError(err);
    }
  );
}

export function getStaffRoleLabel(role, roleTier) {
  if (role === 'driver') {
    return roleTier === 'secondary' ? 'Secondary (Sub) Driver' : 'Primary Driver';
  }
  if (role === 'conductor') {
    return roleTier === 'secondary' ? 'Secondary (Sub) Conductor' : 'Primary Conductor';
  }
  if (role === 'staff') return 'Route Coordinator';
  if (role === 'admin') return 'System Admin';
  return role || 'Staff';
}

export function validateStaffRoleConflict(staffList, busNumber, role, roleTier, currentEmail = null) {
  if (!busNumber || !role || (role !== 'driver' && role !== 'conductor')) {
    return { hasConflict: false };
  }

  const cleanBus = String(busNumber).trim().toLowerCase();
  const cleanEmail = currentEmail ? String(currentEmail).trim().toLowerCase() : null;
  const targetTier = roleTier || 'primary';

  const conflictingMember = staffList.find((s) => {
    if (cleanEmail && s.email && s.email.toLowerCase() === cleanEmail) return false;
    if (s.status === 'Terminated' || s.role === 'revoked') return false;
    const sBus = String(s.assignedBus || '').trim().toLowerCase();
    if (sBus !== cleanBus) return false;
    if (s.role !== role) return false;
    const sTier = s.roleTier || 'primary';
    return sTier === targetTier;
  });

  if (conflictingMember) {
    const roleTitle = role === 'driver' ? 'Driver' : 'Conductor';
    const tierTitle = targetTier === 'primary' ? 'Primary' : 'Secondary';
    return {
      hasConflict: true,
      conflictingMember,
      message: `Bus ${busNumber} already has an assigned ${tierTitle} ${roleTitle} (${conflictingMember.name || conflictingMember.email}).`
    };
  }

  return { hasConflict: false };
}

export async function syncStaffToBus(busNumber, staffData, oldBusNumber = null) {
  try {
    const busesCol = tenantCollection('buses');
    const cleanEmail = staffData.email?.toLowerCase().trim() || '';

    if (oldBusNumber && String(oldBusNumber).trim() !== String(busNumber || '').trim()) {
      const oldQ = query(busesCol, where('number', '==', String(oldBusNumber).trim()));
      const oldSnap = await getDocs(oldQ);
      if (!oldSnap.empty) {
        const oldBusDoc = oldSnap.docs[0];
        const oldBusRef = tenantDoc('buses', oldBusDoc.id);
        const oldData = oldBusDoc.data();
        const oldUpdate = {};

        if (staffData.role === 'driver') {
          if (oldData.primaryDriver?.email?.toLowerCase() === cleanEmail || oldData.driverEmail?.toLowerCase() === cleanEmail) {
            oldUpdate.primaryDriver = null;
            oldUpdate.driver = '';
            oldUpdate.driverName = '';
            oldUpdate.driverEmail = '';
            oldUpdate.driverId = '';
            oldUpdate.phone = '';
          }
          if (oldData.secondaryDriver?.email?.toLowerCase() === cleanEmail) {
            oldUpdate.secondaryDriver = null;
          }
          if (Array.isArray(oldData.driverEmails)) {
            oldUpdate.driverEmails = oldData.driverEmails.filter((e) => e.toLowerCase() !== cleanEmail);
          }
        } else if (staffData.role === 'conductor') {
          if (oldData.primaryConductor?.email?.toLowerCase() === cleanEmail || oldData.conductorEmail?.toLowerCase() === cleanEmail) {
            oldUpdate.primaryConductor = null;
            oldUpdate.conductor = '';
            oldUpdate.conductorName = '';
            oldUpdate.conductorEmail = '';
            oldUpdate.conductorPhone = '';
          }
          if (oldData.secondaryConductor?.email?.toLowerCase() === cleanEmail) {
            oldUpdate.secondaryConductor = null;
          }
          if (Array.isArray(oldData.conductorEmails)) {
            oldUpdate.conductorEmails = oldData.conductorEmails.filter((e) => e.toLowerCase() !== cleanEmail);
          }
        }
        if (Object.keys(oldUpdate).length > 0) {
          await updateDoc(oldBusRef, { ...oldUpdate, updatedAt: serverTimestamp() });
        }
      }
    }

    if (!busNumber) return;

    const q = query(busesCol, where('number', '==', String(busNumber).trim()));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const busDoc = snap.docs[0];
      const busRef = tenantDoc('buses', busDoc.id);
      const busData = busDoc.data();
      const role = staffData.role;
      const tier = staffData.roleTier || 'primary';
      const staffObj = {
        name: staffData.name || '',
        email: cleanEmail,
        phone: staffData.phone || ''
      };

      const busUpdate = {};
      if (role === 'driver') {
        if (tier === 'primary') {
          busUpdate.primaryDriver = staffObj;
          busUpdate.driver = staffObj.name;
          busUpdate.driverName = staffObj.name;
          busUpdate.driverEmail = staffObj.email;
          busUpdate.driverId = staffObj.email;
          busUpdate.phone = staffObj.phone;
        } else {
          busUpdate.secondaryDriver = staffObj;
        }
        const existingEmails = Array.isArray(busData.driverEmails) ? [...busData.driverEmails] : [];
        if (staffObj.email && !existingEmails.some((e) => e.toLowerCase() === staffObj.email)) {
          existingEmails.push(staffObj.email);
        }
        busUpdate.driverEmails = existingEmails;
      } else if (role === 'conductor') {
        if (tier === 'primary') {
          busUpdate.primaryConductor = staffObj;
          busUpdate.conductor = staffObj.name;
          busUpdate.conductorName = staffObj.name;
          busUpdate.conductorEmail = staffObj.email;
          busUpdate.conductorPhone = staffObj.phone;
        } else {
          busUpdate.secondaryConductor = staffObj;
        }
        const existingEmails = Array.isArray(busData.conductorEmails) ? [...busData.conductorEmails] : [];
        if (staffObj.email && !existingEmails.some((e) => e.toLowerCase() === staffObj.email)) {
          existingEmails.push(staffObj.email);
        }
        busUpdate.conductorEmails = existingEmails;
      }

      if (Object.keys(busUpdate).length > 0) {
        await updateDoc(busRef, { ...busUpdate, updatedAt: serverTimestamp() });
      }
    }
  } catch (err) {
    console.warn('Could not sync staff to bus document:', err);
  }
}

export async function createStaffMember(data) {
  const email = String(data.email || '').toLowerCase().trim();
  const tenantId = getActiveTenantKey();

  const requestedRole = String(data.role || 'driver').toLowerCase().trim();
  const role = ['driver', 'conductor', 'staff', 'admin'].includes(requestedRole) ? requestedRole : 'driver';

  if (data.password) {
    try {
      await createSecondaryAuthUser(email, data.password);
    } catch (e) {
      if (e.code !== 'auth/email-already-in-use') {
        throw new Error(`Failed to create login account: ${e.message}`);
      }
    }
  }

  const roleTier = role === 'driver' || role === 'conductor' ? (data.roleTier || 'primary') : null;
  const staffRoleLabel = getStaffRoleLabel(role, roleTier);

  const docRef = doc(db, 'users', email);
  await setDoc(docRef, {
    name: String(data.name || '').trim(),
    email,
    role,
    roleTier,
    staffRoleLabel,
    tenantId,
    phone: String(data.phone || '').trim(),
    assignedBus: String(data.assignedBus || '').trim(),
    assignedBusId: String(data.assignedBusId || '').trim(),
    licenseNumber: String(data.licenseNumber || '').trim(),
    status: data.status || 'Active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  if (data.assignedBus) {
    await syncStaffToBus(data.assignedBus, {
      name: data.name,
      email,
      role,
      roleTier,
      phone: data.phone
    });
  }

  return email;
}

export async function updateStaffMember(email, data) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const docRef = doc(db, 'users', cleanEmail);
  const tenantId = getActiveTenantKey();

  let oldBusNumber = null;
  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      oldBusNumber = existingSnap.data()?.assignedBus || null;
    }
  } catch {
    // ignore read miss
  }

  const requestedRole = String(data.role || 'driver').toLowerCase().trim();
  const role = ['driver', 'conductor', 'staff', 'admin', 'revoked'].includes(requestedRole) ? requestedRole : 'driver';
  const roleTier = role === 'driver' || role === 'conductor' ? (data.roleTier || 'primary') : null;
  const staffRoleLabel = getStaffRoleLabel(role, roleTier);

  const safeUpdate = {
    role,
    roleTier,
    staffRoleLabel,
    tenantId,
    updatedAt: serverTimestamp()
  };

  if (data.name !== undefined) safeUpdate.name = String(data.name || '').trim();
  if (data.phone !== undefined) safeUpdate.phone = String(data.phone || '').trim();
  if (data.assignedBus !== undefined) safeUpdate.assignedBus = String(data.assignedBus || '').trim();
  if (data.assignedBusId !== undefined) safeUpdate.assignedBusId = String(data.assignedBusId || '').trim();
  if (data.licenseNumber !== undefined) safeUpdate.licenseNumber = String(data.licenseNumber || '').trim();
  if (data.status !== undefined) safeUpdate.status = String(data.status || 'Active').trim();

  await updateDoc(docRef, safeUpdate);

  await syncStaffToBus(
    data.assignedBus || '',
    {
      name: data.name,
      email: cleanEmail,
      role,
      roleTier,
      phone: data.phone
    },
    oldBusNumber
  );
}

export async function deleteStaffMember(email) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const docRef = doc(db, 'users', cleanEmail);

  let oldBusNumber = null;
  let role = 'driver';
  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const d = existingSnap.data();
      oldBusNumber = d?.assignedBus || null;
      role = d?.role || 'driver';
    }
  } catch {
    // ignore read miss
  }

  await updateDoc(docRef, {
    status: 'Terminated',
    role: 'revoked',
    assignedBus: '',
    assignedBusId: '',
    terminatedAt: serverTimestamp()
  });

  if (oldBusNumber) {
    await syncStaffToBus('', { email: cleanEmail, role }, oldBusNumber);
  }
}

// ==========================================
// SHIFTS
// ==========================================

export function format24to12(time24) {
  if (!time24 || !time24.includes(':')) return time24 || '—';
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  const m = mStr.slice(0, 2);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h.toString().padStart(2, '0')}:${m} ${ampm}`;
}

export function format12to24(time12) {
  if (!time12) return '08:30';
  if (/^\d{2}:\d{2}$/.test(time12.trim())) return time12.trim();
  const match = time12.trim().match(/(\d+):(\d+)\s*(AM|PM)?/i);
  if (!match) return '08:30';
  let h = parseInt(match[1], 10);
  const m = match[2].padStart(2, '0');
  const ampm = (match[3] || 'AM').toUpperCase();
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return `${h.toString().padStart(2, '0')}:${m}`;
}

export const DEFAULT_SHIFTS = [];
const FALLBACK_SHIFT_1 = { id: 'shift_1', name: 'Morning Shift', startTime: '08:30', endTime: '16:30', enabled: true };
const FALLBACK_SHIFT_2 = { id: 'shift_2', name: 'Afternoon Shift', startTime: '12:00', endTime: '17:30', enabled: false };

export function subscribeToShiftConfig(onUpdate, onError) {
  const docRef = tenantDoc('settings', 'shiftConfig');
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        let shifts = [];
        if (Array.isArray(data.shifts) && data.shifts.length > 0) {
          shifts = data.shifts;
        } else {
          const s1 = {
            id: 'shift_1',
            name: data.shift1Name || 'Shift 1',
            enabled: true,
            startTime: data.shift1Timing ? format12to24(data.shift1Timing.split('-')[0]) : '08:30',
            endTime: data.shift1Timing ? format12to24(data.shift1Timing.split('-')[1]) : '16:30',
            activeDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']
          };
          const s2 = {
            id: 'shift_2',
            name: data.shift2Name || 'Shift 2',
            enabled: Boolean(data.enableShift2),
            startTime: data.shift2Timing ? format12to24(data.shift2Timing.split('-')[0]) : '12:00',
            endTime: data.shift2Timing ? format12to24(data.shift2Timing.split('-')[1]) : '17:30',
            activeDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']
          };
          shifts = [s1, s2];
        }
        onUpdate(shifts, data);
      } else {
        onUpdate(DEFAULT_SHIFTS, {});
      }
    },
    (err) => {
      console.warn('Shift configuration subscription error:', err);
      if (onError) onError(err);
    }
  );
}

export async function saveShiftConfig(shifts = []) {
  const docRef = tenantDoc('settings', 'shiftConfig');
  const s1 = shifts[0] || FALLBACK_SHIFT_1;
  const s2 = shifts[1] || FALLBACK_SHIFT_2;

  const payload = {
    shifts,
    tenantId: getActiveTenantKey(),
    shift1Name: s1.name,
    shift1Timing: `${format24to12(s1.startTime)} - ${format24to12(s1.endTime)}`,
    shift2Name: s2.name,
    shift2Timing: `${format24to12(s2.startTime)} - ${format24to12(s2.endTime)}`,
    enableShift2: Boolean(s2.enabled),
    updatedAt: serverTimestamp()
  };

  await setDoc(docRef, payload, { merge: true });
}

export function subscribeToActiveRuns(onUpdate, onError) {
  const q = query(tenantCollection('driverSessions'), where('status', '==', 'Active'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() }));
      onUpdate(list);
    },
    (err) => {
      console.warn('Active runs subscription error:', err);
      if (onError) onError(err);
    }
  );
}

export function subscribeToShiftHistory(onUpdate, onError, maxItems = 50) {
  const q = query(
    tenantCollection('driverSessions'),
    where('status', '==', 'Stopped'),
    orderBy('startTime', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() }));
      onUpdate(list);
    },
    (err) => {
      console.warn('Shift history subscription error:', err);
      if (onError) onError(err);
    }
  );
}
