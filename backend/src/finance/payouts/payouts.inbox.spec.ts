import { PayoutsService } from './payouts.service';

function build(inbox?: { notify: jest.Mock }) {
  const payout = {
    id: 'p1',
    status: 'pending',
    amount: { toString: () => '100.00' },
    net_amount: { toString: () => '98.00' },
    withholding_amount: { toString: () => '2.00' },
    instructor_id: 'i1',
    method: 'telebirr',
    destination_masked: 'telebirr ••••1234',
  };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    payout: {
      findUnique: jest.fn().mockResolvedValue(payout),
      update: jest.fn(({ data }) => Promise.resolve({ ...payout, ...data })),
    },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    instructorProfile: {
      findUnique: jest.fn().mockResolvedValue({
        user: { id: 'teach', email: 'teacher@example.com' },
      }),
    },
  };
  const ledger = {
    hasEntry: jest.fn().mockResolvedValue(true),
    post: jest.fn().mockResolvedValue(undefined),
  };
  const config = {
    get: (k: string) =>
      k === 'ENCRYPTION_KEY' ? 'ab'.repeat(32) : k === 'NODE_ENV' ? 'test' : '',
  };
  return new PayoutsService(
    prisma as never,
    ledger as never,
    {} as never,
    config as never,
    { add: jest.fn().mockResolvedValue(undefined) } as never,
    undefined,
    inbox as never,
  );
}

describe('payout inbox entries', () => {
  it('a paid payout tells the instructor', async () => {
    const inbox = { notify: jest.fn().mockResolvedValue(undefined) };
    await build(inbox).decide('p1', 'paid', 'admin1');
    expect(inbox.notify).toHaveBeenCalledWith(
      'teach',
      expect.objectContaining({
        type: 'payout_processed',
        body: expect.stringContaining('98.00 ETB'),
      }),
    );
  });

  it('a rejected payout tells the instructor why', async () => {
    const inbox = { notify: jest.fn().mockResolvedValue(undefined) };
    await build(inbox).decide('p1', 'rejected', 'admin1', 'wrong account');
    expect(inbox.notify.mock.calls[0][1]).toMatchObject({
      type: 'payout_failed',
      body: expect.stringContaining('wrong account'),
    });
  });

  it('works without an inbox (command-line tools)', async () => {
    await expect(build().decide('p1', 'paid', 'admin1')).resolves.toMatchObject(
      { status: 'paid' },
    );
  });
});
