import { DynamicModule, Module } from '@nestjs/common';
import { ConditionalModule } from '@nestjs/config';
import { VnPayMockController } from './vnpay-mock.controller';
import { VnPayMockService } from './vnpay-mock.service';

/** Cổng thanh toán giả thay cho VNPAY khi demo. Xóa thư mục này và dòng khai báo ở AppModule là bỏ hẳn. */
@Module({ controllers: [VnPayMockController], providers: [VnPayMockService] })
export class VnPayMockModule {}

/** Chỉ nạp khi `VNPAY_MOCK=true`. Khi bật, ai có link cũng trả được bằng tài khoản thử. */
export const isVnPayMockEnabled = (env: NodeJS.ProcessEnv): boolean => env.VNPAY_MOCK === 'true';

export const registerVnPayMock = (): Promise<DynamicModule> =>
  ConditionalModule.registerWhen(VnPayMockModule, isVnPayMockEnabled, { debug: false });
