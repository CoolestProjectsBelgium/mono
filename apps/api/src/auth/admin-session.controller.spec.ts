import { AdminSessionController } from './admin-session.controller';

describe('AdminSessionController', () => {
  const controller = new AdminSessionController();

  it('reports a valid staff session with its email', () => {
    expect(
      controller.getSession({
        user: { isAdmin: true, adminUser: { email: 'staff@example.test' } },
      }),
    ).toEqual({ isAdmin: true, email: 'staff@example.test' });
  });

  it('reports no staff session without a cookie or with an invalid one', () => {
    expect(controller.getSession({})).toEqual({ isAdmin: false });
    expect(controller.getSession({ user: null })).toEqual({ isAdmin: false });
  });

  it('ignores a participant principal', () => {
    expect(
      controller.getSession({ user: { adminUser: { email: 'x@y' } } }),
    ).toEqual({ isAdmin: false });
  });
});
