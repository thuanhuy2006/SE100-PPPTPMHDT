import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { resolveCorsOrigins } from './core/http/cors-origins';
import { isVnPayMockEnabled } from './modules/vnpay-mock/vnpay-mock.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Chạy sau reverse proxy thì khai báo số lớp proxy để giới hạn lượt gọi tính đúng IP của khách
  const proxyHops = Number(process.env.TRUST_PROXY_HOPS) || 0;
  if (proxyHops > 0) app.set('trust proxy', proxyHops);

  app.setGlobalPrefix('api/v1');

  // Chỉ web khách / admin đã cấu hình được gọi API kèm credentials (không mở cho mọi nguồn)
  app.enableCors({
    origin: resolveCorsOrigins(),
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('SE100 API')
    .setDescription('Tài liệu API hệ thống')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT || 5000;
  await app.listen(port);
  console.log(`🚀 Backend đang chạy tại: http://localhost:${port}/api/v1`);
  console.log(`📖 Swagger API Docs: http://localhost:${port}/api/docs`);
  console.log(
    isVnPayMockEnabled(process.env)
      ? `⚠️  Cổng VNPAY MÔ PHỎNG đang BẬT (VNPAY_MOCK=true), không dùng để thu tiền thật: http://localhost:${port}/api/v1/vnpay-mock`
      : 'Cổng VNPAY mô phỏng đang tắt',
  );
}
bootstrap();
