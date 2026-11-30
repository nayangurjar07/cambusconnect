// src/services/communications.js
import {
  auth,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  getActiveTenantKey,
  tenantCollection,
  tenantDoc
} from '../config/firebase';

// ==========================================
// NOTIFICATIONS
// ==========================================

export function subscribeToNotifications(onUpdate, onError, maxItems = 20) {
  const notifCol = tenantCollection('notifications');
  const q = query(notifCol, orderBy('createdAt', 'desc'), limit(maxItems));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        dateFormatted: d.data().createdAt?.toDate
          ? d.data().createdAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : 'Just now'
      }));
      onUpdate(list);
    },
    (err) => {
      console.error('Error subscribing to notifications:', err);
      if (onError) onError(err);
    }
  );
}

export async function createNotification({ title, message, type = 'info', targetRouteId = 'all', targetRouteName = '' }) {
  const notifCol = tenantCollection('notifications');
  const docRef = await addDoc(notifCol, {
    title: String(title || 'Transit Announcement').trim(),
    message: String(message || '').trim(),
    type,
    targetRouteId,
    targetRouteName,
    tenantId: getActiveTenantKey(),
    createdAt: serverTimestamp()
  });
  return docRef.id;
}

export async function deleteNotification(id) {
  await deleteDoc(tenantDoc('notifications', id));
}

// ==========================================
// SUPPORT QUERIES
// ==========================================

export function subscribeToSupportQueries(onUpdate, onError) {
  const col = tenantCollection('support-queries');
  const q = query(col, orderBy('createdAt', 'desc'));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onUpdate(list);
    },
    (err) => {
      console.error('Error subscribing to support queries:', err);
      if (onError) onError(err);
    }
  );
}

export async function submitSupportQuery(data) {
  const col = tenantCollection('support-queries');
  const currentUser = auth.currentUser;
  const studentEmail = String(currentUser?.email || data.email || data.studentEmail || '').toLowerCase().trim();
  const docRef = await addDoc(col, {
    studentName: String(data.name || data.studentName || 'Student').trim(),
    studentEmail,
    studentId: currentUser?.uid || studentEmail,
    subject: String(data.subject || 'General Inquiry').trim(),
    category: String(data.category || 'Transit').trim(),
    message: String(data.message || '').trim(),
    status: 'Pending',
    tenantId: getActiveTenantKey(),
    createdAt: serverTimestamp()
  });
  return docRef.id;
}

export async function updateQueryStatus(queryId, status, adminNotes = '') {
  const docRef = tenantDoc('support-queries', queryId);
  await updateDoc(docRef, {
    status,
    adminNotes: String(adminNotes || '').trim(),
    resolvedAt: status === 'Resolved' ? serverTimestamp() : null,
    updatedAt: serverTimestamp()
  });
}

export const createSupportQuery = submitSupportQuery;

// ==========================================
// LOST & FOUND
// ==========================================

export function subscribeToLostItems(onUpdate, onError) {
  const col = tenantCollection('lost-items');
  const q = query(col, orderBy('createdAt', 'desc'));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      onUpdate(list);
    },
    (err) => {
      console.error('Error subscribing to lost items:', err);
      if (onError) onError(err);
    }
  );
}

export async function reportLostItem(data) {
  const currentUser = auth.currentUser;
  const userEmail = String(currentUser?.email || data.userEmail || data.email || '').toLowerCase().trim();
  const userId = currentUser?.uid || data.userId || userEmail || '';
  const userName = currentUser?.displayName || data.reportedBy || data.userName || data.contactName || 'Student';
  const itemName = (data.itemName || data.title || 'Lost Item').trim();
  const description = (data.description || '').trim();
  const locationType = data.locationType || (data.campusLocation ? 'CAMPUS' : 'BUS');
  const location =
    data.location ||
    (locationType === 'CAMPUS'
      ? data.campusLocation || 'Campus Area'
      : data.busNumber
      ? `Bus ${data.busNumber}`
      : data.route || 'Campus Bus');
  const tenantId = getActiveTenantKey();

  const payload = {
    title: itemName,
    itemName,
    item: itemName,
    description,
    locationType,
    location,
    route: data.route || location,
    busNumber: data.busNumber || '',
    dateLost: data.dateLost || new Date().toISOString().split('T')[0],
    status: 'Lost',
    userId,
    userEmail,
    userName,
    reportedBy: userName,
    contactName: userName,
    contactEmail: userEmail,
    contactPhone: data.contactPhone || data.userPhone || '',
    userPhone: data.userPhone || data.contactPhone || '',
    tenantId,
    createdAt: serverTimestamp()
  };

  try {
    const col = tenantCollection('lost-items');
    const docRef = await addDoc(col, payload);
    return { success: true, id: docRef.id, refNumber: docRef.id.slice(0, 8).toUpperCase() };
  } catch (err) {
    console.warn('[Lost & Found] Error writing to lost-items:', err.code, err.message);

    if (err.code === 'permission-denied' || String(err.message).includes('permission')) {
      const supportCol = tenantCollection('support-queries');
      const fallbackDoc = await addDoc(supportCol, {
        category: 'Lost & Found',
        subject: `[Lost & Found] ${itemName}`,
        message: `Lost Item: ${itemName}\nLocation: ${location} (${locationType})\nDetails: ${description}\nContact: ${userName} (${userEmail})`,
        studentEmail: userEmail,
        studentId: userId,
        studentName: userName,
        status: 'Open',
        source: 'student_lost_found',
        tenantId,
        createdAt: serverTimestamp()
      });

      return {
        success: true,
        id: fallbackDoc.id,
        refNumber: fallbackDoc.id.slice(0, 8).toUpperCase(),
        note: 'Submitted via Support Coordinator Desk'
      };
    }
    throw err;
  }
}

export async function updateLostItemStatus(itemId, status) {
  const docRef = tenantDoc('lost-items', itemId);
  await updateDoc(docRef, {
    status,
    updatedAt: serverTimestamp()
  });
}

export async function deleteLostItem(itemId) {
  await deleteDoc(tenantDoc('lost-items', itemId));
}

export const subscribeLostFoundItems = subscribeToLostItems;
export const createLostFoundItem = reportLostItem;
