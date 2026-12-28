import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { cardPage, messagePage, otpPage, settingsPage } from './vnpay-mock.pages';
import { REFUND_OUTCOMES, RefundOutcome, TEST_OTP, VnPayMockService, VnPayParams } from './vnpay-mock.service';

const parseLink = (link?: string): VnPayParams => Object.fromEntries(new URLSearchParams(link || ''));
/** Backend và cổng giả chung một tiến trình nhưng vẫn nói chuyện qua HTTP, như với VNPAY thật. */
const ipnUrlOf = (req: Request) => `http://127.0.0.1:${req.socket.localPort}/api/v1/payments/vnpay-ipn`;
const refuse = (res: Response, reason: string) => res.send(messagePage('Không mở được giao dịch', reason));

/** [NV-03] Cổng thanh toán mô phỏng, chỉ có khi `VNPAY_MOCK=true`. Không lưu, không ghi log thông tin khách nhập. */
@ApiExcludeController()
@Controller('vnpay-mock')
export class VnPayMockController {
  constructor(private readonly mock: VnPayMockService) {}

  @Get()
  settings(@Req() req: Request, @Res() res: Response) {
    res.send(settingsPage(req.path, this.mock.refundOutcome));
  }

  @Post()
  saveSettings(@Body() body: VnPayParams, @Req() req: Request, @Res() res: Response) {
    if (Object.keys(REFUND_OUTCOMES).includes(body?.outcome)) this.mock.refundOutcome = body.outcome as RefundOutcome;
    res.redirect(303, req.path);
  }

  @Get('pay')
  open(@Req() req: Request, @Res() res: Response) {
    const link = req.originalUrl.split('?')[1] || '';
    const params = parseLink(link);
    const reason = this.mock.rejectReason(params);
    if (reason) return refuse(res, reason);
    return res.send(cardPage(params, link));
  }

  @Post('pay')
  @HttpCode(200)
  async pay(@Body() body: VnPayParams, @Req() req: Request, @Res() res: Response) {
    const params = parseLink(body?.link);
    const reason = this.mock.rejectReason(params);
    if (reason) return refuse(res, reason);
    if (body.action === 'cancel') return res.redirect(303, await this.mock.finish(params, '24', ipnUrlOf(req)));

    const card = this.mock.findCard(body.card_number);
    if (!card) return res.send(cardPage(params, body.link, 'Chỉ dùng tài khoản thử trong danh sách bên dưới'));
    return res.send(otpPage(params, body.link, card));
  }

  @Post('otp')
  @HttpCode(200)
  async confirmOtp(@Body() body: VnPayParams, @Req() req: Request, @Res() res: Response) {
    const params = parseLink(body?.link);
    const reason = this.mock.rejectReason(params);
    if (reason) return refuse(res, reason);
    const card = this.mock.findCard(body.card_number);
    if (!card) return res.send(cardPage(params, body.link, 'Chỉ dùng tài khoản thử trong danh sách bên dưới'));

    let code: string = card.code;
    if (body.otp?.trim() !== TEST_OTP) {
      const left = this.mock.countWrongOtp(params.vnp_TxnRef);
      if (left > 0) return res.send(otpPage(params, body.link, card, `Sai mã OTP, còn ${left} lần nhập`));
      code = '13';
    }

    const returnUrl = await this.mock.finish(params, code, ipnUrlOf(req));
    if (code === '00' && card.offline) {
      return res.send(messagePage('Đã trả tiền, nhưng mất kết nối về web', 'Mở lại đơn trên web để xem đơn đã được ghi nhận.'));
    }
    return res.redirect(303, returnUrl);
  }

  @Post('transaction')
  @HttpCode(200)
  refund(@Body() body: VnPayParams, @Res() res: Response) {
    const reply = this.mock.refund(body || {});
    if (reply) res.json(reply);
    // Không trả lời: để kết nối treo cho tới khi bên gọi tự hết giờ
  }
}
