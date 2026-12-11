import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service';

@ApiTags('App')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({ summary: 'Health check endpoint' })
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health/supabase')
  @ApiOperation({ summary: 'Kiểm tra trạng thái kết nối Supabase PostgreSQL' })
  async getSupabaseHealth() {
    return this.appService.checkSupabaseHealth();
  }
}
