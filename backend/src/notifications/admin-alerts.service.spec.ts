import {
  AdminAlertsService,
  parseAdminAlertEmails,
} from './admin-alerts.service';
import { JOB_EMAIL } from '../queue/queue.constants';

const ADMINS = [
  { id: 'a1', email: 'Root@Axumia.test' },
  { id: 'a2', email: 'ops@axumia.test' },
];

function build(adminAlertEmail?: string, admins = ADMINS) {
  const prisma = { user: { findMany: jest.fn().mockResolvedValue(admins) } };
  const config = {
    get: (k: string) => (k === 'ADMIN_ALERT_EMAIL' ? adminAlertEmail : ''),
  };
  const inbox = { notifyMany: jest.fn().mockResolvedValue(undefined) };
  const queue = { add: jest.fn().mockResolvedValue(undefined) };
  const svc = new AdminAlertsService(
    prisma as never,
    config as never,
    inbox as never,
    queue as never,
  );
  return { svc, prisma, inbox, queue };
}

const ALERT = {
  type: 'admin_session_flag',
  title: 'Tutoring session needs review',
  body: 'Booking <b1> needs review.',
  link: '/admin',
};

describe('parseAdminAlertEmails', () => {
  it('splits, trims, lower-cases, drops invalid and duplicate addresses', () => {
    expect(
      parseAdminAlertEmails(' A@x.io, b@x.io ,,not-an-email, a@x.io'),
    ).toEqual(['a@x.io', 'b@x.io']);
    expect(parseAdminAlertEmails(undefined)).toEqual([]);
    expect(parseAdminAlertEmails('')).toEqual([]);
  });
});

describe('AdminAlertsService', () => {
  it('without ADMIN_ALERT_EMAIL emails every active admin', async () => {
    const { svc, prisma, queue } = build(undefined);
    await svc.alert(ALERT);
    expect(prisma.user.findMany.mock.calls[0][0].where).toEqual({
      role: 'admin',
      status: 'active',
      deleted_at: null,
    });
    expect(queue.add.mock.calls.map((c) => [c[0], c[1].to])).toEqual([
      [JOB_EMAIL, 'root@axumia.test'],
      [JOB_EMAIL, 'ops@axumia.test'],
    ]);
    expect(queue.add.mock.calls[0][1].html).toContain('&lt;b1&gt;');
  });

  it('with ADMIN_ALERT_EMAIL emails only those addresses', async () => {
    const { svc, queue } = build('alerts@axumia.test, oncall@axumia.test');
    await svc.alert(ALERT);
    expect(queue.add.mock.calls.map((c) => c[1].to)).toEqual([
      'alerts@axumia.test',
      'oncall@axumia.test',
    ]);
  });

  it('always writes an inbox entry for each admin', async () => {
    const { svc, inbox } = build('alerts@axumia.test');
    await svc.alert(ALERT);
    expect(inbox.notifyMany).toHaveBeenCalledWith(['a1', 'a2'], ALERT);
  });

  it('never throws when the database or the queue fails', async () => {
    const { svc, prisma, queue } = build(undefined);
    prisma.user.findMany.mockRejectedValue(new Error('db down'));
    await expect(svc.alert(ALERT)).resolves.toBeUndefined();

    const second = build(undefined);
    second.queue.add.mockRejectedValue(new Error('redis down'));
    await expect(second.svc.alert(ALERT)).resolves.toBeUndefined();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('sends nothing when there is no admin and no address', async () => {
    const { svc, queue } = build(undefined, []);
    await svc.alert(ALERT);
    expect(queue.add).not.toHaveBeenCalled();
  });
});
