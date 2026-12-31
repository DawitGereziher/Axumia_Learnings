import { UsersService, pickUserProfileColumns } from './users.service';

describe('PATCH /users/me profile fields', () => {
  it('keeps only users columns and ignores phone', () => {
    expect(
      pickUserProfileColumns({
        first_name: 'Abebe',
        last_name: undefined,
        image: 'https://cdn.example/a.png',
        phone: '+251911223344',
      }),
    ).toEqual({ first_name: 'Abebe', image: 'https://cdn.example/a.png' });
  });

  it('never sends phone to the users table', async () => {
    const update = jest.fn().mockResolvedValue({ id: 'u1' });
    const svc = new UsersService({ user: { update } } as never, {} as never);
    await svc.updateProfile('u1', { phone: '+251911223344', last_name: 'K' });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { last_name: 'K' },
    });
  });
});
