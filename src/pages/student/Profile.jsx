// src/pages/student/Profile.jsx
import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { PageHeader } from '../../components/layout/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

export function StudentProfile() {
  const { profile, refreshProfile } = useAuth();
  const { showSuccess } = useToast();
  const [syncing, setSyncing] = useState(false);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await refreshProfile();
      showSuccess('Profile details refreshed');
    } finally {
      setSyncing(false);
    }
  };

  const isRevoked = profile?.status === 'Revoked' || profile?.status === 'Inactive' || profile?.status === 'Suspended';
  const passStatus = isRevoked ? (profile?.status || 'Revoked') : (profile?.status || 'Active');

  const fields = [
    { label: 'Full Name', value: profile?.name },
    { label: 'Email', value: profile?.email },
    { label: 'Enrollment ID', value: profile?.collegeId || profile?.enrollment },
    { label: 'Bus Route', value: profile?.busRoute },
    { label: 'Bus Number', value: profile?.assignedBusNumber },
    { label: 'Pickup Stop', value: profile?.pickupStop },
    { label: 'Pass Status', value: passStatus },
    { label: 'Pass Validity', value: profile?.passValidity },
    { label: 'Phone', value: profile?.phone },
  ];

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <PageHeader
        title="Profile"
        subtitle="Your transit account details"
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSync}
            disabled={syncing}
            className="gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync'}</span>
          </Button>
        }
      />

      <Card>
        <div className="p-4 sm:p-5">
          {/* Avatar */}
          <div className="flex items-center justify-between gap-3 mb-4 pb-4 border-b border-gray-100">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-blue-50 text-blue-600 font-semibold text-lg flex items-center justify-center shrink-0">
                {profile?.name ? profile.name.charAt(0).toUpperCase() : 'S'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-900 truncate">{profile?.name || 'Student'}</div>
                <div className="text-xs text-gray-500 truncate">{profile?.email || ''}</div>
              </div>
            </div>
            <Badge variant="primary" className="shrink-0">Student</Badge>
          </div>

          {/* Details */}
          <div className="space-y-3">
            {fields.map(({ label, value }) => (
              <div key={label} className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                <span className="text-gray-500 shrink-0">{label}</span>
                <span className="font-medium text-gray-900 text-right truncate min-w-0">{value || '—'}</span>
              </div>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
