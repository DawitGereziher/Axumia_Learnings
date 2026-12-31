'use client';

import { RefundsPanel } from '@/components/admin/AdminOpsPanels';
import { useAdmin } from '@/components/admin/shared';

export default function AdminRefundsPage() {
  const { showToast } = useAdmin();
  return <RefundsPanel showToast={showToast} />;
}
