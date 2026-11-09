import { Module } from '@nestjs/common';
import { SurchargePoliciesController } from './surcharge-policies.controller';
import { SurchargePoliciesService } from './surcharge-policies.service';

@Module({
  controllers: [SurchargePoliciesController],
  providers: [SurchargePoliciesService],
  exports: [SurchargePoliciesService],
})
export class SurchargePoliciesModule { }

