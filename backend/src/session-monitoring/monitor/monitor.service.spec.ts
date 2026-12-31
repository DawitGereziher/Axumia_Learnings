import { MonitorService } from './monitor.service';

function build() {
  const prisma = { booking: { update: jest.fn().mockResolvedValue({}) } };
  const alerts = { alert: jest.fn().mockResolvedValue(undefined) };
  const svc = new MonitorService(
    prisma as never,
    {} as never,
    {} as never,
    alerts as never,
  );
  return { svc, alerts };
}

describe('MonitorService admin alerts', () => {
  it.each(['no_start', 'early_end'] as const)(
    'a %s flag alerts the admins',
    async (flag) => {
      const { svc, alerts } = build();
      await svc.flagBooking('b1', flag);
      expect(alerts.alert).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'admin_session_flag',
          body: expect.stringContaining('b1'),
          link: '/admin/sessions',
        }),
      );
    },
  );

  it.each(['short_session', 'unmonitored', null] as const)(
    'a %s flag does not alert (payout is not held)',
    async (flag) => {
      const { svc, alerts } = build();
      await svc.flagBooking('b1', flag);
      expect(alerts.alert).not.toHaveBeenCalled();
    },
  );

  it('an alert failure does not fail the flagging', async () => {
    const { svc, alerts } = build();
    alerts.alert.mockRejectedValue(new Error('boom'));
    await expect(svc.flagBooking('b1', 'no_start')).resolves.toBeUndefined();
  });
});
