import { ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** [BE3-23] Giới hạn số lần gọi API auth theo IP; vượt mức trả 429. */
@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  protected async throwThrottlingException(_context: ExecutionContext): Promise<void> {
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
