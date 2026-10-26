import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PromotionsService } from './promotions.service';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { ApplyPromotionDto } from './dto/apply-promotion.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';

@ApiTags('Promotions (Khuyến mãi & Mã giảm giá)')
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách mã khuyến mãi' })
  async findAll() {
    return this.promotionsService.findAll();
  }

  @Post('validate')
  @ApiOperation({ summary: 'Kiểm tra mã giảm giá và tính số tiền được khấu trừ' })
  async validate(@Body() dto: ApplyPromotionDto) {
    return this.promotionsService.validateAndCalculate(dto);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo mới mã khuyến mãi (Admin)' })
  async create(@Body() dto: CreatePromotionDto) {
    return this.promotionsService.create(dto);
  }
}
