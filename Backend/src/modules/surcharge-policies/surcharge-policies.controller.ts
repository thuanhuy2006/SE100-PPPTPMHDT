import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { SurchargePoliciesService } from './surcharge-policies.service';
import { CreateSurchargePolicyDto } from './dto/create-surcharge-policy.dto';
import { UpdateSurchargePolicyDto } from './dto/update-surcharge-policy.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Surcharge Policies (Chính sách đơn giá phụ thu & phạt)')
@Controller('surcharge-policies')
export class SurchargePoliciesController {
  constructor(private readonly surchargePoliciesService: SurchargePoliciesService) { }

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các chính sách phụ thu hiện hành' })
  @ApiQuery({ name: 'branchId', required: false, description: 'Lọc theo chi nhánh áp dụng' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean, description: 'Bao gồm chính sách đã vô hiệu hóa' })
  async findAll(
    @Query('branchId') branchId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    // [NV-01] Hỏi theo trạm thì trả biểu phí đang áp dụng: mỗi mã một dòng, giá riêng thắng giá chung
    if (branchId && includeInactive !== 'true') {
      return this.surchargePoliciesService.getEffectivePolicies(branchId);
    }
    return this.surchargePoliciesService.findAll(branchId, includeInactive === 'true');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết chính sách phụ thu theo ID' })
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.surchargePoliciesService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo mới chính sách phụ thu (Admin)' })
  async create(@Body() dto: CreateSurchargePolicyDto, @CurrentUser() user: any) {
    return this.surchargePoliciesService.create(dto, user);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật đơn giá hoặc mô tả chính sách phụ thu (Admin/Manager)' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSurchargePolicyDto,
    @CurrentUser() user: any,
  ) {
    return this.surchargePoliciesService.update(id, dto, user);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Vô hiệu hóa chính sách phụ thu (Admin)' })
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.surchargePoliciesService.remove(id, user);
  }
}

