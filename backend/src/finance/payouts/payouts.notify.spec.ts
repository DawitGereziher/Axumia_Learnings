import { PayoutsService } from './payouts.service';
import { JOB_EMAIL, JOB_PAYOUT_PROCESSED } from '../../queue/queue.constants';

function build(queueAdd: jest.Mock) {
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
      findUnique: jest
        .fn()
        .mockResolvedValue({ user: { email: 'teacher@example.com' } }),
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
    { add: queueAdd } as never,
  );
}

describe('payout notifications', () => {
  it('a paid payout produces JOB_PAYOUT_PROCESSED with the fields its consumer reads', async () => {
    const add = jest.fn().mockResolvedValue(undefined);
    await build(add).decide('p1', 'paid', 'admin1');
    expect(add).toHaveBeenCalledWith(JOB_PAYOUT_PROCESSED, {
      email: 'teacher@example.com',
      amount: '98.00',
      currency: 'ETB',
    });
  });

  it('a rejected payout still sends the plain email', async () => {
    const add = jest.fn().mockResolvedValue(undefined);
    await build(add).decide('p1', 'rejected', 'admin1', 'wrong account');
    expect(add.mock.calls[0][0]).toBe(JOB_EMAIL);
  });

  it('a queue failure does not undo the decision', async () => {
    const add = jest.fn().mockRejectedValue(new Error('redis down'));
    await expect(
      build(add).decide('p1', 'paid', 'admin1'),
    ).resolves.toMatchObject({ status: 'paid' });
  });
});
