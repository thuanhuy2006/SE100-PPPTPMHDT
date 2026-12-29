import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';

// Core Modules
import { SupabaseModule } from './core/supabase/supabase.module';
import { AuthModule } from './core/auth/auth.module';

// Business Modules
import { BranchesModule } from './modules/branches/branches.module';
import { VehicleModelsModule } from './modules/vehicle-models/vehicle-models.module';
import { VehiclesModule } from './modules/vehicles/vehicles.module';
import { CustomersModule } from './modules/customers/customers.module';
import { StaffsModule } from './modules/staffs/staffs.module';
import { PromotionsModule } from './modules/promotions/promotions.module';
import { RentalAgreementsModule } from './modules/rental-agreements/rental-agreements.module';
import { OperationsModule } from './modules/operations/operations.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { DebtsModule } from './modules/debts/debts.module';
import { TransferOrdersModule } from './modules/transfer-orders/transfer-orders.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SurchargePoliciesModule } from './modules/surcharge-policies/surcharge-policies.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { MaintenanceRecordsModule } from './modules/maintenance-records/maintenance-records.module';
import { registerVnPayMock } from './modules/vnpay-mock/vnpay-mock.module';
import { SystemSettingsModule } from './modules/system-settings/system-settings.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { NotificationsModule } from './modules/notifications/notifications.module';

// Background Jobs
import { SchedulerModule } from './jobs/scheduler/scheduler.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../.env'],
    }),
    SupabaseModule,
    AuthModule,
    BranchesModule,
    VehicleModelsModule,
    VehiclesModule,
    CustomersModule,
    StaffsModule,
    PromotionsModule,
    RentalAgreementsModule,
    OperationsModule,
    PaymentsModule,
    DebtsModule,
    TransferOrdersModule,
    ReportsModule,
    SurchargePoliciesModule,
    IncidentsModule,
    MaintenanceRecordsModule,
    registerVnPayMock(),
    SystemSettingsModule,
    AuditLogsModule,
    NotificationsModule,
    SchedulerModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
