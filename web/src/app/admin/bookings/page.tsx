'use client';

import { BookingOutcomePanel } from '@/components/admin/AdminOpsPanels';
import { useAdmin } from '@/components/admin/shared';

export default function AdminBookingOutcomePage() {
  const { showToast } = useAdmin();
  return <BookingOutcomePanel showToast={showToast} />;
}
