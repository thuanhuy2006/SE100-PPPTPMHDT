import { TransferOrdersController } from './transfer-orders.controller';

describe('TransferOrdersController', () => {
  // created_by / approved_by tham chiếu staffs.staff_id, khác với id tài khoản đăng nhập (auth.users.id)
  const user = { id: 'auth-user-id', role: 'MANAGER', profile: { id: 'staff-id', userId: 'auth-user-id' } };
  const service = { createTransferOrder: jest.fn(), approveTransferOrder: jest.fn() };
  const controller = new TransferOrdersController(service as any);

  it('[TRANSFER-01] ghi người tạo lệnh bằng staff_id, không phải id đăng nhập', async () => {
    const dto = { from_branch_id: 'b1', to_branch_id: 'b2', vehicle_ids: ['v1'] };
    await controller.create(dto, user);
    expect(service.createTransferOrder).toHaveBeenCalledWith(dto, 'staff-id', user);
  });

  it('[TRANSFER-02] ghi người duyệt lệnh bằng staff_id, không phải id đăng nhập', async () => {
    await controller.approve('t1', user);
    expect(service.approveTransferOrder).toHaveBeenCalledWith('t1', 'staff-id', user);
  });
});
