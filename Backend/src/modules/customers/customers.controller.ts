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
  UseInterceptors,
  UploadedFile,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery, ApiConsumes } from '@nestjs/swagger';
import { CustomersService } from './customers.service';
import { OcrService, UploadedImageFile } from './ocr.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { OcrExtractDto } from './dto/ocr-extract.dto';
import { KycUploadUrlDto } from './dto/kyc-upload-url.dto';
import { QueryEligibilityDto } from './dto/query-eligibility.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Customers (Khách hàng & Định danh CCCD)')
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customersService: CustomersService,
    private readonly ocrService: OcrService,
  ) {}

  @Post('ocr')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary: 'Trích xuất OCR ảnh CCCD / Hộ chiếu / GPLX (không ghi đè DB, trả về dữ liệu để người dùng kiểm tra & sửa tay)',
  })
  async extractOcr(
    @Body() dto: OcrExtractDto,
    @UploadedFile() file?: UploadedImageFile,
  ) {
    return this.ocrService.extractDocument({
      document_type: dto.document_type,
      file,
      image_base64: dto.image_base64,
      image_url: dto.image_url,
      raw_text: dto.raw_text,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tìm kiếm danh sách khách hàng' })
  @ApiQuery({ name: 'search', required: false, description: 'Tìm theo SĐT, Tên, Số CCCD' })
  async findAll(@Query('search') search?: string) {
    return this.customersService.findAll(search);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xem chi tiết hồ sơ khách hàng và lịch sử nợ' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.customersService.findOne(id, user);
  }

  @Get(':id/eligibility')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Kiểm tra tín nhiệm và điều kiện thuê xe của khách (Khách hàng tự xem hoặc Nhân viên)' })
  async checkEligibility(
    @Param('id') id: string,
    @Query() query: QueryEligibilityDto,
    @CurrentUser() user: any,
  ) {
    return this.customersService.checkEligibility(id, user, query);
  }

  @Get(':id/kyc-documents')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Cấp link xem ảnh giấy tờ KYC (CCCD/GPLX) có thời hạn cho nhân viên hoặc chính khách hàng đó (BE3-11)',
  })
  async getKycDocuments(@Param('id') id: string, @CurrentUser() user: any) {
    return this.customersService.getKycDocumentUrls(id, user);
  }

  @Post(':id/kyc-documents/upload-url')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cấp signed upload URL để tải ảnh KYC lên bucket private kyc-documents (BE3-11)',
  })
  async createKycUploadUrl(
    @Param('id') id: string,
    @Body() body: KycUploadUrlDto,
    @CurrentUser() user: any,
  ) {
    return this.customersService.createKycUploadUrl(
      id,
      body.document_side,
      body.file_ext,
      user,
    );
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo hồ sơ khách hàng mới tại quầy (Nhân viên / Quản trị)' })
  async create(@Body() dto: CreateCustomerDto) {
    return this.customersService.create(dto);
  }

  @Put(':id/verify-original')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Xác nhận đã đối chiếu bản gốc CCCD/Hộ chiếu + GPLX (kyc_status -> ORIGINAL_VERIFIED)',
  })
  async verifyOriginal(@Param('id') id: string) {
    return this.customersService.verifyOriginal(id);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật thông tin khách hàng' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
    @CurrentUser() user: any,
  ) {
    return this.customersService.update(id, dto, user);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa hồ sơ khách hàng (Admin — chặn nếu đang có hợp đồng hoặc công nợ UNPAID)' })
  async remove(@Param('id') id: string) {
    return this.customersService.remove(id);
  }
}
