'use client';

import { HelpDisputesPanel } from '@/components/admin/AdminOpsPanels';
import { useAdmin } from '@/components/admin/shared';

export default function AdminHelpDisputesPage() {
  const { showToast } = useAdmin();
  return <HelpDisputesPanel showToast={showToast} />;
}
