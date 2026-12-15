import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { resolveCorsOrigins } from './core/http/cors-origins';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Ảnh biên bản (4 góc xe khi giao/nhận, ảnh sự cố) được gửi dạng chuỗi ảnh nén trong JSON,
  // nên nâng giới hạn body mặc định 100kb của Express.
  app.useBodyParser('json', { limit: '10mb' });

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
}
bootstrap();
