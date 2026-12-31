'use client';

import { ReviewReportsPanel } from '@/components/admin/AdminOpsPanels';
import { useAdmin } from '@/components/admin/shared';

export default function AdminReviewReportsPage() {
  const { showToast } = useAdmin();
  return <ReviewReportsPanel showToast={showToast} />;
}
